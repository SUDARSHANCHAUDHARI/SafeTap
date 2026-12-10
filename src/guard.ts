import { cleanLabel, elementsAt, findRef } from "./screen.ts";
import type { Action, Element, Screen } from "./types.ts";

/**
 * Fixed safety rules. These run in code before every action and never ask the model's opinion.
 *  - allow:  do it
 *  - ask:    do it only if the person says yes, for this one action
 *  - reject: don't do it, tell the model why, keep going
 *  - stop:   end the run
 */
export type Decision = "allow" | "ask" | "reject" | "stop";
export interface Verdict {
  decision: Decision;
  reason: string;
  /** The owner has to do this part (sign-in, codes, payment). */
  handover?: boolean;
}

export interface GuardContext {
  allowApps: string[];
  homePackage: string;
  extraRiskWords?: string[];
}

const RISK_GROUPS: Record<string, string[]> = {
  money: [
    "pay", "pay now", "payment", "buy", "buy now", "purchase", "checkout", "check out", "place order", "order now",
    "subscribe", "donate", "transfer", "send money", "top up", "book now", "rent", "upgrade", "tip",
  ],
  send: ["send", "post", "publish", "share", "reply", "tweet", "comment", "submit", "invite", "call", "dial", "forward"],
  delete: [
    "delete", "remove", "erase", "uninstall", "clear data", "clear storage", "clear cache", "reset", "factory reset",
    "discard", "unsubscribe", "block", "report", "sign out", "log out", "logout", "disable", "revoke", "archive",
  ],
  install: ["install", "download", "allow", "accept", "agree", "grant", "enable"],
};

const CONFIRM_WORDS = ["ok", "confirm", "continue", "next", "done", "yes", "proceed", "apply", "save"];

const AMOUNT =
  /(?:[$€£¥₹฿]\s?\d[\d,]*(?:\.\d{1,2})?)|(?:\b\d[\d,]*(?:\.\d{1,2})?\s?(?:usd|eur|gbp|thb|inr|jpy|baht|rs\.?)\b)/i;
const MONEY_CONTEXT = /\b(total|amount due|subtotal|order summary|payment method|you pay|grand total)\b/i;
const HANDOVER =
  /\b(otp|one[- ]time (?:pass)?code|verification code|captcha|i'?m not a robot|two[- ]factor|2-step verification|security code|cvv|cvc|card number|enter your pin)\b/i;

function wordRegex(words: string[]): RegExp {
  const escaped = words.map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/ /g, "\\s+"));
  return new RegExp(`(?:^|[^\\p{L}\\p{N}])(${escaped.join("|")})(?:$|[^\\p{L}\\p{N}])`, "iu");
}

const RISK_RES = Object.entries(RISK_GROUPS).map(([group, words]) => ({ group, re: wordRegex(words) }));
const CONFIRM_RE = wordRegex(CONFIRM_WORDS);

/** Which risk group a label falls in, if any. */
export function riskOf(label: string, extra: string[] = []): string | null {
  const text = label.replace(/_/g, " ");
  for (const { group, re } of RISK_RES) if (re.test(text)) return group;
  if (extra.length && wordRegex(extra).test(text)) return "custom";
  return null;
}

export function moneyOnScreen(screen: Screen): boolean {
  return AMOUNT.test(screen.allText) || MONEY_CONTEXT.test(screen.allText);
}

/** Checks on the screen itself, before the model is even asked. */
export function checkScreen(screen: Screen, ctx: GuardContext): Verdict {
  if (screen.hasPassword) {
    return { decision: "stop", handover: true, reason: "A password field is on screen. Signing in is yours to do." };
  }
  if (HANDOVER.test(screen.allText)) {
    return { decision: "stop", handover: true, reason: "A code, captcha or card screen is showing. That is yours to do." };
  }
  if (!screen.pkg) return { decision: "stop", reason: "Could not tell which app is on screen, so SafeTap stops." };
  if (screen.pkg !== ctx.homePackage && !ctx.allowApps.includes(screen.pkg)) {
    return { decision: "stop", reason: `The phone is in ${screen.pkg}, which is not on the allowed list.` };
  }
  return { decision: "allow", reason: "" };
}

/** Judge a tap from what the screen says about the element, never from the model's description. */
function tapVerdict(el: Element, screen: Screen, ctx: GuardContext): Verdict {
  const text = el.riskText;
  const shown = el.label || el.resourceId || "an unnamed element";
  const group = riskOf(text, ctx.extraRiskWords);
  if (group) return { decision: "ask", reason: `"${shown}" looks like a ${group} action.` };
  if (moneyOnScreen(screen) && (!text.trim() || CONFIRM_RE.test(text))) {
    return { decision: "ask", reason: `This screen shows money, and "${shown}" may confirm it.` };
  }
  return { decision: "allow", reason: "" };
}

function pointVerdict(x: number, y: number, target: string, screen: Screen, ctx: GuardContext): Verdict {
  const hits = elementsAt(screen, x, y);
  for (const el of hits) {
    const v = tapVerdict(el, screen, ctx);
    if (v.decision !== "allow") return v;
  }
  if (!hits.some((e) => e.label)) {
    return { decision: "ask", reason: `SafeTap cannot read what is at (${x},${y}). The model says it is: "${cleanLabel(target)}".` };
  }
  return { decision: "allow", reason: "" };
}

/** Checks on one proposed action against the current screen. */
/**
 * The actions the home screen permits, in the order the refusal message lists them.
 * `open_app` is still checked against the allowed list; the rest always pass.
 * Keep this in step with the first switch in `checkAction` — a test asserts they agree.
 */
export const HOME_ALLOWED = ["open_app", "back", "home", "wait", "finish", "give_up"] as const;

export function checkAction(action: Action, screen: Screen, ctx: GuardContext): Verdict {
  const onHome = screen.pkg === ctx.homePackage;
  switch (action.type) {
    case "finish":
    case "give_up":
    case "wait":
    case "back":
    case "home":
      return { decision: "allow", reason: "" };
    case "open_app":
      return ctx.allowApps.includes(action.package)
        ? { decision: "allow", reason: "" }
        : { decision: "reject", reason: `${action.package} is not on the allowed list: ${ctx.allowApps.join(", ")}.` };
  }
  if (onHome) return { decision: "reject", reason: `On the home screen only these are allowed: ${HOME_ALLOWED.join(", ")}.` };

  switch (action.type) {
    case "swipe":
      return { decision: "allow", reason: "" };
    case "tap": {
      const el = findRef(screen, action.ref);
      if (!el) return { decision: "reject", reason: `${action.ref} is not on the current screen. Use a ref from the latest list.` };
      return tapVerdict(el, screen, ctx);
    }
    case "tap_point": {
      if (screen.quality === "good") {
        return { decision: "reject", reason: "The layout is readable. Tap by @ref, not by position." };
      }
      return pointVerdict(action.x, action.y, action.target, screen, ctx);
    }
    case "type_text": {
      const el = findRef(screen, action.ref);
      if (!el) return { decision: "reject", reason: `${action.ref} is not on the current screen.` };
      if (el.password) return { decision: "stop", handover: true, reason: "That is a password field. SafeTap never types passwords." };
      if (!el.editable) return { decision: "reject", reason: `${action.ref} is not a text field.` };
      if (/\b\d(?:[ -]?\d){12,18}\b/.test(action.text)) return { decision: "stop", reason: "That text looks like a card number." };
      return { decision: "allow", reason: "" };
    }
    case "enter": {
      const field = screen.elements.find((e) => e.focused && e.editable);
      return field?.search ? { decision: "allow", reason: "" } : { decision: "ask", reason: "Enter outside a search box may send or submit." };
    }
  }
}

export type Effect = "changed" | "no_effect" | "new_app";

export function effectOf(before: Screen, after: Screen): Effect {
  if (before.pkg !== after.pkg) return "new_app";
  return before.fingerprint === after.fingerprint ? "no_effect" : "changed";
}

/** Warns, then stops, when the agent is stuck. */
export class Progress {
  private noEffect = 0;
  private rejects = 0;
  private visits = new Map<string, number>();

  record(effect: Effect, fingerprint: string): { warn?: string; stop?: string } {
    this.rejects = 0;
    this.noEffect = effect === "no_effect" ? this.noEffect + 1 : 0;
    const visits = (this.visits.get(fingerprint) ?? 0) + 1;
    this.visits.set(fingerprint, visits);
    if (this.noEffect >= 5) return { stop: "Five actions in a row changed nothing." };
    if (visits >= 5) return { stop: "The same screen came back five times. The agent is going in circles." };
    if (this.noEffect >= 2) return { warn: `The last ${this.noEffect} actions changed nothing. Try something different or give_up.` };
    if (visits >= 3) return { warn: `You have been on this exact screen ${visits} times. Try another route or give_up.` };
    return {};
  }

  reject(): { stop?: string } {
    this.rejects += 1;
    return this.rejects >= 4 ? { stop: "Four actions in a row were refused or invalid." } : {};
  }
}
