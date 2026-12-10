import type { Model, ModelInput, ModelReply } from "../src/model.ts";
import type { Device } from "../src/types.ts";

export type Op = { op: string; args: unknown[] };

/** A phone made of scripted screens. `next` decides which screen follows each action. */
export class FakeDevice implements Device {
  ops: Op[] = [];
  current: string;
  private readonly next: (op: Op, current: string) => string;

  constructor(start: string, next: (op: Op, current: string) => string = (_op, cur) => cur) {
    this.current = start;
    this.next = next;
  }

  private act(op: string, ...args: unknown[]): void {
    const o = { op, args };
    this.ops.push(o);
    this.current = this.next(o, this.current);
  }

  async dumpUi(): Promise<string> {
    return this.current;
  }
  async screencap(): Promise<Buffer> {
    return Buffer.from("png");
  }
  async tap(x: number, y: number): Promise<void> {
    this.act("tap", Math.round(x), Math.round(y));
  }
  async swipe(x1: number, y1: number, x2: number, y2: number, ms: number): Promise<void> {
    this.act("swipe", x1, y1, x2, y2, ms);
  }
  async key(name: "back" | "home" | "enter"): Promise<void> {
    this.act("key", name);
  }
  async inputText(text: string): Promise<void> {
    this.act("text", text);
  }
  async launch(pkg: string): Promise<void> {
    this.act("launch", pkg);
  }
  async homePackage(): Promise<string> {
    return "com.android.launcher3";
  }
}

/** A model that replays tool calls in order and records what it was shown. */
export class ScriptedModel implements Model {
  readonly name = "scripted";
  seen: ModelInput[] = [];
  private readonly calls: (ModelReply["call"] | ((input: ModelInput) => ModelReply["call"]))[];

  constructor(calls: (ModelReply["call"] | ((input: ModelInput) => ModelReply["call"]))[]) {
    this.calls = calls;
  }

  async decide(input: ModelInput): Promise<ModelReply> {
    this.seen.push(input);
    const next = this.calls.shift();
    const call = typeof next === "function" ? next(input) : next;
    return { call: call === undefined ? { name: "give_up", input: { reason: "script ran out" } } : call, text: "" };
  }
}

export const call = (name: string, input: Record<string, unknown> = {}) => ({ name, input });
