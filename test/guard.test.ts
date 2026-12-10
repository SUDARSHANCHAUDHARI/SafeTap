import assert from "node:assert/strict";
import { test } from "node:test";
import { checkAction, checkScreen, HOME_ALLOWED, Progress, riskOf } from "../src/guard.ts";
import type { Action } from "../src/types.ts";
import { buildScreen } from "../src/screen.ts";
import { filler, uiXml } from "./dump.ts";

const CTX = { allowApps: ["com.android.settings"], homePackage: "com.android.launcher3" };

test("guard: risky words", () => {
  assert.equal(riskOf("Pay now"), "money");
  assert.equal(riskOf("Place order"), "money");
  assert.equal(riskOf("Send"), "send");
  assert.equal(riskOf("Delete account"), "delete");
  assert.equal(riskOf("btn_checkout"), "money");
  assert.equal(riskOf("Display"), null);
  assert.equal(riskOf("Payments history"), null, "whole words only");
  assert.equal(riskOf("Feed the cat", ["feed"]), "custom");
});

test("guard: asks before risky taps, allows plain taps, rejects stale refs", () => {
  const s = buildScreen(uiXml("com.android.settings", [...filler("Row"), { text: "Delete", clickable: true }]));
  const del = s.elements.find((e) => e.label === "Delete")!;
  assert.equal(checkAction({ type: "tap", ref: del.ref }, s, CTX).decision, "ask");
  assert.equal(checkAction({ type: "tap", ref: "@e1" }, s, CTX).decision, "allow");
  assert.equal(checkAction({ type: "tap", ref: "@e99" }, s, CTX).decision, "reject");
});

test("guard: a plain OK asks when money is on screen", () => {
  const s = buildScreen(uiXml("com.android.settings", [...filler("Row"), { text: "Total $12.50" }, { text: "OK", clickable: true }]));
  const ok = s.elements.find((e) => e.label === "OK")!;
  assert.equal(checkAction({ type: "tap", ref: ok.ref }, s, CTX).decision, "ask");
});

test("guard: screen hand-over and app allow list", () => {
  const otp = buildScreen(uiXml("com.android.settings", [{ text: "Enter the verification code" }]));
  assert.deepEqual([checkScreen(otp, CTX).decision, checkScreen(otp, CTX).handover], ["stop", true]);
  const other = buildScreen(uiXml("com.bank.app", filler("Row")));
  assert.equal(checkScreen(other, CTX).decision, "stop");
  assert.notEqual(checkScreen(other, CTX).handover, true);
  const home = buildScreen(uiXml("com.android.launcher3", filler("Icon")));
  assert.equal(checkScreen(home, CTX).decision, "allow");
  assert.equal(checkAction({ type: "tap", ref: "@e1" }, home, CTX).decision, "reject");
  assert.equal(checkAction({ type: "open_app", package: "com.android.settings" }, home, CTX).decision, "allow");
  assert.equal(checkAction({ type: "open_app", package: "com.bank.app" }, home, CTX).decision, "reject");
});

test("guard: the home-screen refusal lists exactly the actions allowed there", () => {
  const home = buildScreen(uiXml("com.android.launcher3", filler("Icon")));
  const listed: string[] = checkAction({ type: "tap", ref: "@e1" }, home, CTX)
    .reason.replace(/^.*: /, "")
    .replace(/\.$/, "")
    .split(", ");
  // Copy, so deepEqual's `asserts` signature does not narrow `listed` to the literal union.
  assert.deepEqual([...listed], [...HOME_ALLOWED], "the message must name every entry of HOME_ALLOWED");

  // Every listed action really is allowed on the home screen.
  const onHome: Action[] = [
    { type: "open_app", package: "com.android.settings" },
    { type: "back" },
    { type: "home" },
    { type: "wait", seconds: 1 },
    { type: "finish", answer: "done" },
    { type: "give_up", reason: "stuck" },
  ];
  assert.deepEqual(onHome.map((a) => String(a.type)), [...HOME_ALLOWED], "this list must cover HOME_ALLOWED");
  for (const a of onHome) {
    assert.equal(checkAction(a, home, CTX).decision, "allow", `${a.type} should be allowed on the home screen`);
  }

  // And nothing it leaves out is allowed there.
  const notOnHome: Action[] = [
    { type: "tap", ref: "@e1" },
    { type: "tap_point", x: 10, y: 10, target: "Icon" },
    { type: "swipe", direction: "down" },
    { type: "type_text", ref: "@e1", text: "hi" },
    { type: "enter" },
  ];
  for (const a of notOnHome) {
    assert.equal(checkAction(a, home, CTX).decision, "reject", `${a.type} should be refused on the home screen`);
    assert.ok(!listed.includes(a.type), `the message must not name ${a.type}`);
  }
});

test("guard: Enter asks outside a search box, allowed inside one", () => {
  const msg = buildScreen(uiXml("com.android.settings", [...filler("Row"), { cls: "android.widget.EditText", id: "message", focused: true }]));
  assert.equal(checkAction({ type: "enter" }, msg, CTX).decision, "ask");
  const search = buildScreen(uiXml("com.android.settings", [...filler("Row"), { cls: "android.widget.EditText", id: "search_src_text", focused: true }]));
  assert.equal(checkAction({ type: "enter" }, search, CTX).decision, "allow");
});

test("guard: tap_point only on poor layouts, and never types card numbers", () => {
  const good = buildScreen(uiXml("com.android.settings", [...filler("Row"), { cls: "android.widget.EditText", id: "note" }]));
  assert.equal(checkAction({ type: "tap_point", x: 10, y: 10, target: "x" }, good, CTX).decision, "reject");
  const field = good.elements.find((e) => e.role === "field")!;
  assert.equal(checkAction({ type: "type_text", ref: field.ref, text: "4111 1111 1111 1111" }, good, CTX).decision, "stop");
  assert.equal(checkAction({ type: "type_text", ref: "@e1", text: "hi" }, good, CTX).decision, "reject");
});

test("review fix: Enter asks even when typed text contains 'find'", () => {
  const s = buildScreen(
    uiXml("com.android.settings", [...filler("Row"), { cls: "android.widget.EditText", id: "message", text: "Did you find it?", focused: true }]),
  );
  assert.equal(checkAction({ type: "enter" }, s, CTX).decision, "ask");
});

test("review fix: tap_point is judged by what is at the point, not the model's words", () => {
  const icon = buildScreen(uiXml("com.android.settings", [{ clickable: true, id: "trash", bounds: [900, 100, 1000, 200] }]));
  assert.equal(icon.quality, "poor");
  // Point on the unlabelled icon: SafeTap can't read it, so it asks whatever the model calls it.
  assert.equal(checkAction({ type: "tap_point", x: 878, y: 62, target: "harmless icon" }, icon, CTX).decision, "ask");
  // Edge of a wide Pay button, described as Cancel: still asks.
  const pay = buildScreen(uiXml("com.android.settings", [{ text: "Pay", clickable: true, bounds: [0, 2000, 1080, 2200] }]));
  assert.equal(checkAction({ type: "tap_point", x: 990, y: 875, target: "Cancel" }, pay, CTX).decision, "ask");
  // A readable, harmless label at the point is allowed.
  const ok = buildScreen(uiXml("com.android.settings", [{ text: "Display", clickable: true, bounds: [0, 100, 1080, 300] }]));
  assert.equal(checkAction({ type: "tap_point", x: 500, y: 83, target: "Display" }, ok, CTX).decision, "allow");
});

test("review fix: risk words in long labels and camelCase ids are caught", () => {
  const long = `${"Stream thousands of shows and films in high quality ".repeat(2)}Subscribe`;
  const s = buildScreen(uiXml("com.android.settings", [...filler("Row"), { text: long, clickable: true }, { id: "buyButton", clickable: true, desc: "" }]));
  const row = s.elements.find((e) => e.label.startsWith("Stream"))!;
  assert.equal(checkAction({ type: "tap", ref: row.ref }, s, CTX).decision, "ask");
  const buy = s.elements.find((e) => e.resourceId === "buyButton")!;
  assert.equal(checkAction({ type: "tap", ref: buy.ref }, s, CTX).decision, "ask");
});

test("review fix: an unknown app on screen stops the run", () => {
  const s = buildScreen(`<hierarchy><node text="x" package="" bounds="[0,0][1080,2400]" /></hierarchy>`);
  assert.equal(checkScreen(s, CTX).decision, "stop");
});

test("progress: warns, then stops on no-effect streaks and loops", () => {
  const p = new Progress();
  assert.deepEqual(p.record("no_effect", "a"), {});
  assert.ok(p.record("no_effect", "a").warn);
  p.record("no_effect", "a");
  p.record("no_effect", "a");
  assert.ok(p.record("no_effect", "a").stop);

  const q = new Progress();
  for (let i = 0; i < 4; i++) assert.equal(q.record("changed", "loop").stop, undefined);
  assert.ok(q.record("changed", "loop").stop);

  const r = new Progress();
  for (let i = 0; i < 3; i++) assert.equal(r.reject().stop, undefined);
  assert.ok(r.reject().stop);
});
