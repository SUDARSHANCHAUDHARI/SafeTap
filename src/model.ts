import { validPackage } from "./adb.ts";
import type { Action, Direction } from "./types.ts";

export interface ModelInput {
  system: string;
  prompt: string;
  /** PNG, sent only when the layout is hard to read. */
  image?: Buffer;
}

export interface ModelReply {
  /** Name and raw input of the single tool call, or null if the model gave none. */
  call: { name: string; input: Record<string, unknown> } | null;
  text: string;
}

export interface Model {
  readonly name: string;
  decide(input: ModelInput): Promise<ModelReply>;
}

interface ToolSpec {
  name: string;
  description: string;
  input_schema: {
    type: "object";
    properties: Record<string, unknown>;
    required: string[];
    additionalProperties: false;
  };
}

function tool(name: string, description: string, properties: Record<string, unknown>): ToolSpec {
  return { name, description, input_schema: { type: "object", properties, required: Object.keys(properties), additionalProperties: false } };
}

const REF = { type: "string", description: "An element ref from the latest screen list, like @e4." };

export const TOOLS: ToolSpec[] = [
  tool("tap", "Tap an element from the latest screen list.", { ref: REF }),
  tool("tap_point", "Only when the layout quality is poor or unusable: tap a point you can see in the screenshot.", {
    x: { type: "integer", description: "0-999 across" },
    y: { type: "integer", description: "0-999 down" },
    target: { type: "string", description: "What you are tapping, in a few words" },
  }),
  tool("type_text", "Tap a text field and type plain ASCII text into it, all in one call.", { ref: REF, text: { type: "string" } }),
  tool("swipe", "Scroll the screen. 'up' moves the content up to show what is below.", {
    direction: { type: "string", enum: ["up", "down", "left", "right"] },
  }),
  tool("back", "Press the Android back key.", {}),
  tool("home", "Go to the home screen.", {}),
  tool("enter", "Press Enter in the focused text field.", {}),
  tool("open_app", "Open an app by package name. Only packages on the allowed list work.", { package: { type: "string" } }),
  tool("wait", "Wait for the screen to finish loading.", { seconds: { type: "integer", minimum: 1, maximum: 5 } }),
  tool("finish", "The task is done. Give the answer using only values you read on screen.", { answer: { type: "string" } }),
  tool("give_up", "The task cannot be done, or you are stuck. Say why honestly.", { reason: { type: "string" } }),
];

function str(input: Record<string, unknown>, key: string): string | null {
  const v = input[key];
  return typeof v === "string" && v.length > 0 ? v : null;
}

function int(input: Record<string, unknown>, key: string, min: number, max: number): number | null {
  const v = typeof input[key] === "string" ? Number(input[key]) : input[key];
  return typeof v === "number" && Number.isFinite(v) && v >= min && v <= max ? Math.round(v) : null;
}

/** Validate a tool call into an Action. Returns an error string the model can read if it is malformed. */
export function toAction(name: string, input: Record<string, unknown>): Action | string {
  switch (name) {
    case "tap": {
      const ref = str(input, "ref");
      return ref && /^@e\d+$/.test(ref) ? { type: "tap", ref } : "tap needs a ref like @e4.";
    }
    case "tap_point": {
      const x = int(input, "x", 0, 999);
      const y = int(input, "y", 0, 999);
      const target = str(input, "target");
      return x !== null && y !== null && target ? { type: "tap_point", x, y, target } : "tap_point needs x, y (0-999) and target.";
    }
    case "type_text": {
      const ref = str(input, "ref");
      const text = typeof input.text === "string" ? input.text : null;
      return ref && /^@e\d+$/.test(ref) && text !== null ? { type: "type_text", ref, text } : "type_text needs ref and text.";
    }
    case "swipe": {
      const d = str(input, "direction");
      return d && ["up", "down", "left", "right"].includes(d) ? { type: "swipe", direction: d as Direction } : "swipe needs a direction.";
    }
    case "back":
    case "home":
    case "enter":
      return { type: name };
    case "open_app": {
      const pkg = str(input, "package");
      return pkg && validPackage(pkg) ? { type: "open_app", package: pkg } : "open_app needs a package name like com.android.settings.";
    }
    case "wait": {
      const seconds = int(input, "seconds", 1, 5);
      return seconds !== null ? { type: "wait", seconds } : "wait needs seconds from 1 to 5.";
    }
    case "finish": {
      const answer = str(input, "answer");
      return answer ? { type: "finish", answer } : "finish needs an answer.";
    }
    case "give_up": {
      const reason = str(input, "reason");
      return reason ? { type: "give_up", reason } : "give_up needs a reason.";
    }
    default:
      return `Unknown tool ${name}.`;
  }
}

export function describeAction(a: Action): string {
  switch (a.type) {
    case "tap":
      return `tap ${a.ref}`;
    case "tap_point":
      return `tap_point (${a.x},${a.y}) "${a.target}"`;
    case "type_text":
      return `type_text ${a.ref} "${a.text}"`;
    case "swipe":
      return `swipe ${a.direction}`;
    case "open_app":
      return `open_app ${a.package}`;
    case "wait":
      return `wait ${a.seconds}s`;
    case "finish":
      return `finish: ${a.answer}`;
    case "give_up":
      return `give_up: ${a.reason}`;
    default:
      return a.type;
  }
}
