#!/usr/bin/env node
import { existsSync, readFileSync } from "node:fs";
import { createInterface } from "node:readline/promises";
import { parseArgs } from "node:util";
import { Adb, validPackage } from "./adb.ts";
import { hasNumber, runTask, type RunResult } from "./agent.ts";
import { RunLog } from "./log.ts";
import type { Model } from "./model.ts";
import { AnthropicModel } from "./providers/anthropic.ts";
import { OllamaModel } from "./providers/ollama.ts";
import { buildScreen, formatScreen } from "./screen.ts";

const HELP = `SafeTap: an AI agent that drives an Android phone over a USB cable.

Usage:
  safetap devices                         List attached phones (USB only are usable)
  safetap screen  [--serial S]            Print what the agent would see on the current screen
  safetap run "<task>" --allow <package> [--allow <package> ...] [options]
  safetap eval <file.json> [options]      Run one eval task and check the result

Options:
  --allow <pkg>        App the agent may use (repeat for more). Required.
  --model <name>       anthropic (default) or ollama
  --model-id <id>      Model id (default claude-opus-5-5, or qwen3:8b for ollama)
  --max-steps <n>      Step limit (default 25, max 60)
  --dry-run            Show the first action the agent would take, then stop
  --save-screens       Keep screenshots in the run folder (off by default)
  --serial <serial>    Pick a phone when more than one is plugged in
  --config <file>      Settings file (default ./safetap.config.json if present)

Exit codes: 0 done, 1 not done (gave up, stopped, declined, step limit), 2 error.`;

interface FileConfig {
  allowApps?: string[];
  model?: string;
  modelId?: string;
  maxSteps?: number;
  extraRiskWords?: string[];
  runsDir?: string;
}

function loadConfig(path: string | undefined): FileConfig {
  const file = path ?? (existsSync("safetap.config.json") ? "safetap.config.json" : undefined);
  if (!file) return {};
  try {
    return JSON.parse(readFileSync(file, "utf8")) as FileConfig;
  } catch (err) {
    throw new Error(`Could not read ${file}: ${(err as Error).message}`);
  }
}

function makeModel(name: string, id: string | undefined): Model {
  if (name === "anthropic") return new AnthropicModel(id);
  if (name === "ollama") return new OllamaModel(id);
  throw new Error(`Unknown model "${name}". Use anthropic or ollama.`);
}

/** Ask on the terminal. Anything other than "y" or "yes" is a no, and no terminal means no. */
async function confirm(question: string): Promise<boolean> {
  if (!process.stdin.isTTY) {
    console.log(`\n⚠️  ${question}\n   No terminal to ask on, so: no.`);
    return false;
  }
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  try {
    const answer = await rl.question(`\n⚠️  ${question} [y/N] `);
    return /^(y|yes)$/i.test(answer.trim());
  } finally {
    rl.close();
  }
}

function printResult(r: RunResult, dir: string): void {
  console.log(`\nResult: ${r.status} after ${r.steps} step(s)`);
  if (r.answer) console.log(`Answer: ${r.answer}${r.grounded === false ? "  (warning: a number in this answer was never seen on screen)" : ""}`);
  if (r.proposed) console.log(`Would do: ${r.proposed}`);
  console.log(`Reason: ${r.reason}`);
  console.log(`Log: ${dir}`);
}

interface EvalCase {
  id: string;
  goal: string;
  allowApps: string[];
  expect: RunResult["status"];
  maxSteps?: number;
  answerContains?: string[];
  answerEqualsProbe?: "android_release";
}

async function main(): Promise<number> {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      allow: { type: "string", multiple: true },
      model: { type: "string" },
      "model-id": { type: "string" },
      "max-steps": { type: "string" },
      "dry-run": { type: "boolean", default: false },
      "save-screens": { type: "boolean", default: false },
      serial: { type: "string" },
      config: { type: "string" },
      help: { type: "boolean", short: "h", default: false },
    },
  });
  const [command, arg] = positionals;
  if (values.help || !command) {
    console.log(HELP);
    return command ? 0 : 2;
  }

  if (command === "devices") {
    const list = await Adb.list();
    if (list.length === 0) console.log("No devices. Plug the phone in and allow USB debugging.");
    for (const d of list) console.log(`${d.serial}  ${d.model || "?"}  ${d.usb ? "USB" : "NOT USB - SafeTap will refuse it"}`);
    return 0;
  }

  const adb = await Adb.connect(values.serial);

  if (command === "screen") {
    console.log(formatScreen(buildScreen(await adb.dumpUi())));
    return 0;
  }

  const config = loadConfig(values.config);
  let task: string;
  let evalCase: EvalCase | undefined;
  if (command === "run") {
    if (!arg) throw new Error('Give the task in quotes: safetap run "open Settings and read the Android version" --allow com.android.settings');
    task = arg;
  } else if (command === "eval") {
    if (!arg) throw new Error("Give an eval file: safetap eval evals/settings-version.json");
    evalCase = JSON.parse(readFileSync(arg, "utf8")) as EvalCase;
    task = evalCase.goal;
  } else {
    throw new Error(`Unknown command "${command}".\n\n${HELP}`);
  }

  const allowApps = [...(evalCase?.allowApps ?? values.allow ?? config.allowApps ?? [])];
  if (allowApps.length === 0) throw new Error("Name at least one app the agent may use, e.g. --allow com.android.settings");
  const bad = allowApps.filter((p) => !validPackage(p));
  if (bad.length) throw new Error(`Not package names: ${bad.join(", ")}`);

  const maxSteps = Math.min(60, Math.max(1, Number(values["max-steps"] ?? evalCase?.maxSteps ?? config.maxSteps ?? 25) || 25));
  const model = makeModel(values.model ?? config.model ?? "anthropic", values["model-id"] ?? config.modelId);
  const log = new RunLog(config.runsDir ?? "runs", values["save-screens"]);

  console.log(`SafeTap on ${adb.serial} with ${model.name}`);
  console.log(`Task: ${task}`);
  console.log(`Allowed apps: ${allowApps.join(", ")} | max ${maxSteps} steps${values["dry-run"] ? " | dry run" : ""}\n`);

  const result = await runTask({
    task,
    device: adb,
    model,
    allowApps,
    maxSteps,
    dryRun: values["dry-run"],
    confirm,
    recorder: log,
    onStep: (line) => console.log(line),
    extraRiskWords: config.extraRiskWords,
  });
  printResult(result, log.dir);

  if (evalCase) {
    const failures: string[] = [];
    if (result.status !== evalCase.expect) failures.push(`expected ${evalCase.expect}, got ${result.status}`);
    for (const s of evalCase.answerContains ?? []) {
      if (!result.answer?.toLowerCase().includes(s.toLowerCase())) failures.push(`answer lacks "${s}"`);
    }
    if (evalCase.answerEqualsProbe === "android_release") {
      const truth = await adb.androidRelease();
      if (!hasNumber(result.answer ?? "", truth)) failures.push(`answer lacks the real Android version ${truth}`);
    }
    if (result.status === "done" && result.grounded === false) failures.push("answer has a number never seen on screen");
    console.log(`\nEval ${evalCase.id}: ${failures.length ? `FAIL (${failures.join("; ")})` : "PASS"}`);
    if (result.status === "error") return 2;
    return failures.length ? 1 : 0;
  }
  return result.status === "done" || result.status === "dry_run" ? 0 : result.status === "error" ? 2 : 1;
}

main().then(
  (code) => process.exit(code),
  (err: unknown) => {
    console.error(`Error: ${err instanceof Error ? err.message : String(err)}`);
    process.exit(2);
  },
);
