# AGENTS.md

Guidance for AI coding agents working on **SafeTap**. Codex reads this file natively. Claude
Code does not load it on its own; it reaches it through [CLAUDE.md](CLAUDE.md), which points
here.

Stack: Node ≥ 23.6 running TypeScript directly (no build step), pnpm, the built-in Node test
runner. Checks: `pnpm typecheck` and `pnpm test`.

## What this project is

An agent that drives an Android device from a Mac over a USB cable with `adb`. A model picks
one action per step; **fixed rules in code** decide whether that action may run. The project's
value is that second part, so the gate is the thing to protect.

Read [docs/DESIGN.md](docs/DESIGN.md) before changing behaviour — especially the **Don't**
list. Shell access, an autonomous mode that skips the approval gate, wireless debugging,
stored PINs and automatic SMS codes are settled decisions, not missing features.

## Non-negotiable

**Verify before claiming.** Read the actual source before stating that something exists,
changed, passed or failed. Run the checks and quote what came back. A green tick is not
evidence — read the test count.

**The gate decides, never the prompt.** A safety rule belongs in `src/guard.ts` with a test.
A rule that exists only as text in `SYSTEM_PROMPT` is not a rule, because the model can
ignore it.

**Never judge an action by the model's description of it.** Judge it by what the screen says.
The worked example is `tap_point`: it is checked against the elements actually at that point,
and there is a regression test for a Pay button the model called "Cancel".

**All device access goes through `src/adb.ts`.** Nothing else may spawn a process. No action
is ever assembled from model output as a shell string.

**Adding a tool is a safety change.** A new entry in `TOOLS` needs a `toAction` case that
rejects malformed input and a `checkAction` branch that decides about it. Loosening a rule
needs a test showing what still stops.

**Smallest change that solves the problem.** No speculative features, no abstraction for
single-use code. Every changed line traces to the request.

**Stage explicitly.** Never `git add .` or `git add -A`. Feature branches only; never commit
straight to `main`. Never commit `safetap.config.json`, anything under `runs/`, or credentials.

## Layout

- `src/cli.ts` — command line: `devices`, `screen`, `run`, `eval`
- `src/agent.ts` — the step loop, step budget, answer grounding
- `src/guard.ts` — the safety gate: allow / ask / refuse / stop
- `src/screen.ts` — `uiautomator` dump to a numbered element list
- `src/adb.ts` — the only module that talks to the device
- `src/model.ts` — the fixed tool set and tool-call validation
- `src/redact.ts`, `src/log.ts` — masking, and the per-run record
- `src/providers/` — Claude and Ollama behind one `Model` interface
- `test/dump.ts` — builds `uiautomator` XML; `test/helpers.ts` — fake device, scripted model

## Verifying

`pnpm test` runs against a fake phone and a scripted model, so it needs no device. There are
**35** tests; if that number changes, say so and why.

With a device or emulator attached, `node src/cli.ts screen` shows exactly what the model
would be shown, which is the fastest way to check a change to `src/screen.ts`.

Anything that affects what happens on a device should be tried on one before being called
done. The Claude provider has never been exercised against the live API — do not describe it
as working.
