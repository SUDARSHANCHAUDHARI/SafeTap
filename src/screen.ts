import { createHash } from "node:crypto";
import type { Element, Screen, TreeQuality } from "./types.ts";

interface RawNode {
  attrs: Record<string, string>;
  children: RawNode[];
}

const MAX_ELEMENTS = 150;
const MAX_LABEL = 80;
const MIN_SIZE = 5;

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };

function decode(value: string): string {
  return value.replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (whole, name: string) => {
    if (name.startsWith("#x") || name.startsWith("#X")) return String.fromCodePoint(parseInt(name.slice(2), 16));
    if (name.startsWith("#")) return String.fromCodePoint(parseInt(name.slice(1), 10));
    return ENTITIES[name] ?? whole;
  });
}

function parseAttrs(source: string): Record<string, string> {
  const attrs: Record<string, string> = {};
  for (const m of source.matchAll(/([\w:-]+)="([^"]*)"/g)) attrs[m[1]] = decode(m[2]);
  return attrs;
}

/** Parse a `uiautomator dump` file into a node tree. Returns the top-level nodes. */
export function parseUiXml(xml: string): RawNode[] {
  const root: RawNode = { attrs: {}, children: [] };
  const stack: RawNode[] = [root];
  for (const m of xml.matchAll(/<node\b([^>]*?)(\/?)>|<\/node>/g)) {
    if (m[0] === "</node>") {
      if (stack.length > 1) stack.pop();
      continue;
    }
    const node: RawNode = { attrs: parseAttrs(m[1]), children: [] };
    stack[stack.length - 1].children.push(node);
    if (m[2] !== "/") stack.push(node);
  }
  return root.children;
}

function bounds(value: string | undefined): [number, number, number, number] | null {
  const m = value?.match(/^\[(-?\d+),(-?\d+)\]\[(-?\d+),(-?\d+)\]$/);
  return m ? [Number(m[1]), Number(m[2]), Number(m[3]), Number(m[4])] : null;
}

/** Text the model may see: no angle brackets (so it can't forge tags), one line, capped. */
export function cleanLabel(text: string): string {
  const one = text.replace(/[<>]/g, (c) => (c === "<" ? "‹" : "›")).replace(/\s+/g, " ").trim();
  return one.length > MAX_LABEL ? `${one.slice(0, MAX_LABEL - 1)}…` : one;
}

function ownLabel(a: Record<string, string>): string {
  return a.text || a["content-desc"] || a.hint || "";
}

function descendantText(node: RawNode, out: string[] = []): string[] {
  for (const child of node.children) {
    if (child.attrs.password === "true") continue;
    const t = ownLabel(child.attrs);
    if (t) out.push(t);
    descendantText(child, out);
  }
  return out;
}

function roleOf(a: Record<string, string>, editable: boolean, scrollable: boolean, clickable: boolean): Element["role"] {
  const cls = a.class ?? "";
  if (editable) return "field";
  if (/Switch|Toggle/.test(cls)) return "switch";
  if (/CheckBox|RadioButton/.test(cls)) return "checkbox";
  if (scrollable) return "list";
  if (clickable) return "button";
  return "text";
}

function quality(elements: Element[]): TreeQuality {
  if (elements.length === 0) return "unusable";
  const named = elements.filter((e) => e.label).length;
  const controls = elements.filter((e) => e.clickable || e.editable);
  const unnamed = controls.filter((e) => !e.label).length;
  if (named < 6) return "poor";
  if (named < 20 && controls.length >= 3 && unnamed / controls.length >= 2 / 3) return "poor";
  return "good";
}

/** Turn a `uiautomator dump` into the compact element list SafeTap works with. */
export function buildScreen(xml: string): Screen {
  const top = parseUiXml(xml);
  const all: { node: RawNode; box: [number, number, number, number] }[] = [];
  let width = 0;
  let height = 0;
  const walk = (node: RawNode) => {
    const box = bounds(node.attrs.bounds);
    if (box) {
      width = Math.max(width, box[2]);
      height = Math.max(height, box[3]);
      all.push({ node, box });
    }
    node.children.forEach(walk);
  };
  top.forEach(walk);

  const pkg = (top[0]?.attrs.package ?? "").replace(/[^\w.]/g, "");
  const elements: Element[] = [];
  const seen = new Set<string>();
  const texts: string[] = [];
  let hasPassword = false;

  for (const { node, box } of all) {
    const a = node.attrs;
    const [l, t, r, b] = box;
    if (r - l < MIN_SIZE || b - t < MIN_SIZE) continue;
    if (a["visible-to-user"] === "false") continue;
    const password = a.password === "true";
    if (password) hasPassword = true;
    const editable = /EditText|AutoCompleteTextView/.test(a.class ?? "");
    const clickable = a.clickable === "true" || a["long-clickable"] === "true";
    const scrollable = a.scrollable === "true";
    let fullLabel = password ? "" : ownLabel(a);
    if (fullLabel) texts.push(fullLabel);
    if (!fullLabel && clickable && !password) fullLabel = descendantText(node).join(" ");
    if (!fullLabel && !clickable && !editable && !scrollable && !password) continue;
    const label = cleanLabel(fullLabel);
    const role = roleOf(a, editable, scrollable, clickable);
    const key = `${role}|${label}|${box.join(",")}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const cx = Math.round((l + r) / 2);
    const cy = Math.round((t + b) / 2);
    const resourceId = (a["resource-id"] ?? "").split("/").pop() ?? "";
    const idWords = resourceId.replace(/([a-z0-9])([A-Z])/g, "$1 $2").replace(/[_-]+/g, " ");
    const search = editable && /\b(search|query)\b|search_?src|searchview/i.test(`${idWords} ${resourceId} ${a.hint ?? ""} ${a["content-desc"] ?? ""} ${a.class ?? ""}`);
    elements.push({
      ref: "",
      role,
      label,
      search,
      riskText: [password ? "" : fullLabel, a["content-desc"] ?? "", idWords].filter(Boolean).join(" ").replace(/\s+/g, " "),
      box,
      resourceId,
      clickable,
      editable,
      scrollable,
      password,
      focused: a.focused === "true",
      checked: a.checkable === "true" ? a.checked === "true" : null,
      px: { x: cx, y: cy },
      grid: { x: 0, y: 0 },
    });
  }

  const kept = elements.slice(0, MAX_ELEMENTS);
  kept.forEach((e, i) => {
    e.ref = `@e${i + 1}`;
    e.grid = {
      x: width ? Math.min(999, Math.round((e.px.x / width) * 999)) : 0,
      y: height ? Math.min(999, Math.round((e.px.y / height) * 999)) : 0,
    };
  });

  const fingerprint = createHash("sha1")
    .update(pkg)
    .update(kept.map((e) => `${e.role}|${e.label}|${Math.round(e.grid.x / 50)},${Math.round(e.grid.y / 50)}|${e.checked}|${e.focused}`).join("\n"))
    .digest("hex")
    .slice(0, 16);

  return { pkg, width, height, elements: kept, quality: quality(kept), fingerprint, hasPassword, allText: texts.join("\n") };
}

/** The screen as text for the model. Labels are already cleaned of angle brackets. */
export function formatScreen(screen: Screen): string {
  const lines = [`App: ${screen.pkg || "unknown"} | layout quality: ${screen.quality} | positions on a 0-999 grid`];
  for (const e of screen.elements) {
    const state = e.checked === null ? "" : e.checked ? " [on]" : " [off]";
    const name = e.password ? "[password field - never type here]" : e.label ? `"${e.label}"` : "(no name)";
    const focus = e.focused ? " [focused]" : "";
    lines.push(`${e.ref} ${e.role} ${name}${state}${focus} (${e.grid.x},${e.grid.y})`);
  }
  if (screen.elements.length === 0) lines.push("(no readable elements)");
  return lines.join("\n");
}

export function findRef(screen: Screen, ref: string): Element | undefined {
  return screen.elements.find((e) => e.ref === ref);
}

/** Every element whose bounds contain a grid point (for screenshot-mode taps), smallest first. */
export function elementsAt(screen: Screen, x: number, y: number): Element[] {
  const px = (x / 999) * screen.width;
  const py = (y / 999) * screen.height;
  return screen.elements
    .filter((e) => px >= e.box[0] && px <= e.box[2] && py >= e.box[1] && py <= e.box[3])
    .sort((a, b) => (a.box[2] - a.box[0]) * (a.box[3] - a.box[1]) - (b.box[2] - b.box[0]) * (b.box[3] - b.box[1]));
}
