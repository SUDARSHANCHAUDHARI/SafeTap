import { appendFileSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { redact } from "./redact.ts";

/** A run's record on your Mac. Text is redacted before it is written. Screenshots only with --save-screens. */
export class RunLog {
  readonly dir: string;
  private readonly saveScreens: boolean;

  constructor(root: string, saveScreens: boolean) {
    const stamp = new Date().toISOString().replace(/[:.]/g, "-");
    this.dir = join(root, stamp);
    this.saveScreens = saveScreens;
    mkdirSync(this.dir, { recursive: true });
  }

  step(entry: Record<string, unknown>): void {
    appendFileSync(join(this.dir, "steps.jsonl"), `${redact(JSON.stringify(entry))}\n`);
  }

  screen(step: number, png: Buffer): void {
    if (this.saveScreens) writeFileSync(join(this.dir, `step-${String(step).padStart(2, "0")}.png`), png);
  }

  result(result: unknown): void {
    writeFileSync(join(this.dir, "result.json"), `${redact(JSON.stringify(result, null, 2))}\n`);
  }
}
