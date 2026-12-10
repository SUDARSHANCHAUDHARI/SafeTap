# CLAUDE.md

Project context for Claude Code working on SafeTap.

The shared instructions for every agent are in [AGENTS.md](AGENTS.md) — read that first.
Claude Code does not load `AGENTS.md` on its own, so read it explicitly at the start of a
session.

## What this is

An agent that drives an Android device from a Mac over a USB cable with `adb`. Nothing is
installed on the device. A model picks one action per step; fixed rules in `src/guard.ts`
decide whether it may run. Protect that boundary above all else.

## Rules

- TypeScript strict mode. No `any`; narrow `unknown` instead.
- `erasableSyntaxOnly` and `verbatimModuleSyntax` are on, and there is no build step, so use
  `import type` for types and avoid syntax Node cannot simply erase — no enums, no
  parameter properties.
- Import with explicit `.ts` extensions, as the existing files do.
- Always handle the failure path. Device calls, model calls and file reads all fail in normal
  use; a thrown adb error is meant to become feedback the model can act on, not a crash.
- Never hardcode a credential, and never add one to a test or fixture.
- Do not weaken a safety rule to make a test pass.

## Commands

```bash
pnpm typecheck
pnpm test                     # 35 tests, no device needed
node src/cli.ts devices       # with a device attached
node src/cli.ts screen        # what the model would be shown
```

## Where things live

See the layout list in [AGENTS.md](AGENTS.md). The short version: `guard.ts` is the safety
gate, `adb.ts` is the only module that touches the device, and `screen.ts` is what the model
is allowed to see.

## Claude-only working rules

- Edit for existing files, Write only for new files or a full rewrite.
- Never route a file write through Bash to get past a hook. If a hook blocks a change,
  report it and stop.
- Local-only files (`.claude/`, `safetap.config.json`, `runs/`) are git-ignored and stay that
  way.
