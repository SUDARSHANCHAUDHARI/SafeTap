/** One element on the phone screen, as the model sees it. */
export interface Element {
  ref: string;
  role: "button" | "field" | "list" | "switch" | "checkbox" | "text";
  label: string;
  resourceId: string;
  clickable: boolean;
  editable: boolean;
  scrollable: boolean;
  password: boolean;
  focused: boolean;
  checked: boolean | null;
  /** A search box, judged from its id, hint, description or class, never from typed text. */
  search: boolean;
  /** Full, untruncated text for the safety rules: label, description and id words. */
  riskText: string;
  /** Bounds in device pixels: left, top, right, bottom. */
  box: [number, number, number, number];
  /** Centre in real device pixels (used for the actual tap). */
  px: { x: number; y: number };
  /** Centre on a 0-999 grid (what the model sees). */
  grid: { x: number; y: number };
}

export type TreeQuality = "good" | "poor" | "unusable";

export interface Screen {
  pkg: string;
  width: number;
  height: number;
  elements: Element[];
  quality: TreeQuality;
  fingerprint: string;
  hasPassword: boolean;
  /** Every visible string on the screen, for the safety rules (not sent to the model). */
  allText: string;
}

export type Direction = "up" | "down" | "left" | "right";

export type Action =
  | { type: "tap"; ref: string }
  | { type: "tap_point"; x: number; y: number; target: string }
  | { type: "type_text"; ref: string; text: string }
  | { type: "swipe"; direction: Direction }
  | { type: "back" }
  | { type: "home" }
  | { type: "enter" }
  | { type: "open_app"; package: string }
  | { type: "wait"; seconds: number }
  | { type: "finish"; answer: string }
  | { type: "give_up"; reason: string };

/** The only things SafeTap can do to a phone. There is no shell access. */
export interface Device {
  dumpUi(): Promise<string>;
  screencap(): Promise<Buffer>;
  tap(x: number, y: number): Promise<void>;
  swipe(x1: number, y1: number, x2: number, y2: number, ms: number): Promise<void>;
  key(name: "back" | "home" | "enter"): Promise<void>;
  inputText(text: string): Promise<void>;
  launch(pkg: string): Promise<void>;
  homePackage(): Promise<string>;
}
