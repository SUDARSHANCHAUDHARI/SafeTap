# Contributing

Thanks for looking at SafeTap. It is a safety-first project, so the bar for a change that
touches the gate is higher than the bar for a change that touches the CLI.

## Dev setup

You need Node 23.6 or newer, pnpm, and the Android platform tools (`adb`) on your `PATH`.

```bash
pnpm install
```

There is no build step. Node runs the TypeScript directly, so `src/cli.ts` is the entry
point as it is.

## Checks

Both must pass before a pull request:

```bash
pnpm typecheck
pnpm test
```

`pnpm test` uses the built-in Node test runner against a fake phone and a scripted model, so
it needs no device. CI runs the same two commands plus `pnpm audit --prod` on Node 24.

Nothing goes straight to `main` — every change needs a pull request, and two checks must pass
before it can merge: `typecheck · test · audit`, and CodeQL as `Analyze (javascript-typescript)`.
A pull request that changes only documentation still reports the first check, but skips the build
itself, so prose costs nobody a full run.

You do not need a device to work on most of this. With one attached you can also run:

```bash
node src/cli.ts devices       # lists attached phones; USB-only are usable
node src/cli.ts screen        # prints what the agent would see right now
```

## Project layout

```
src/
├── cli.ts            command line: devices / screen / run / eval
├── agent.ts          the step loop, the step budget, answer grounding
├── guard.ts          the safety gate — allow / ask / refuse / stop
├── screen.ts         uiautomator dump to a numbered element list
├── adb.ts            the only place that talks to the device
├── model.ts          the fixed tool set and tool-call validation
├── redact.ts         masks keys, card numbers and codes
├── log.ts            per-run steps.jsonl and result.json
└── providers/
    ├── anthropic.ts  Claude through the official SDK
    └── ollama.ts     a local model, nothing leaves the machine
test/
├── dump.ts           builds uiautomator XML for tests
├── helpers.ts        the fake device and the scripted model
└── *.test.ts         one file per module
evals/                eval cases run with `node src/cli.ts eval <file>`
docs/DESIGN.md        the rules and the reasons behind them
```

## Guidelines

- **All device access goes through `adb.ts`.** Nothing else may spawn a process.
- **The gate decides, never the prompt.** A new safety rule belongs in `guard.ts` with a
  test, not in `SYSTEM_PROMPT`. A rule that only exists as prompt text is not a rule.
- **Never judge an action by what the model called it.** Judge it by what the screen says.
  `tap_point` is the worked example: it is checked against the elements actually at that
  point, and there is a regression test for a Pay button described as "Cancel".
- **Adding a tool is a safety change.** Any new entry in `TOOLS` needs a `toAction` case
  that rejects malformed input and a `checkAction` branch that decides about it.
- A loosened safety rule needs a test showing what still stops.
- Read [docs/DESIGN.md](docs/DESIGN.md) first, especially the "Don't" list. Several things
  that look like obvious features are deliberately absent.
- Never commit secrets, `safetap.config.json`, or anything from `runs/` — all git-ignored.

## Filing issues

Use the templates in `.github/ISSUE_TEMPLATE/`. For anything the agent did on a device,
include the exact command, the model and model id, and the relevant lines from the run's
`steps.jsonl` — with any real values masked if the redactor missed them.

For a security issue, do not open a public issue. See [SECURITY.md](SECURITY.md).
