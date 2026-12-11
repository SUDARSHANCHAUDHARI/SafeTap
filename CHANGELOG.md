# Changelog

All notable changes to this project are documented here.

The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project
adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Changed

- CI is one workflow again. The previous pair — a build that ignored documentation paths and a
  companion that reported a check for them — meant a pull request touching both code and
  documentation reported the same required check name twice, once from a job that did no work.
  The single workflow decides inside the job whether anything needs building, and fails closed:
  unless every changed file is documentation, the full build runs
  ([#39](https://github.com/SUDARSHANCHAUDHARI/SafeTap/issues/39)).

## [0.1.1] — 2026-12-11

### Fixed

- The home-screen refusal message named only `open_app`, `back` and `finish`, while the gate
  in fact also permits `home`, `wait` and `give_up` there. A model refused on the
  home screen was being told three of its six real options, which pushed it towards the
  looping behaviour the `impossible-menu` eval shows. The list now lives in one exported
  constant, and a test asserts the message names exactly the actions the gate allows — in both
  directions, so neither an omission nor a stale extra can return
  ([#21](https://github.com/SUDARSHANCHAUDHARI/SafeTap/issues/21)).

### Changed

- Documentation corrected against the code, in four places that each claimed something the
  source does not say: `docs/DESIGN.md` described the home screen as permitting only an app
  launch; the README, `AGENTS.md` and `CLAUDE.md` gave the test count as 34 when the suite had
  grown to 35; a JSDoc comment in `src/guard.ts` sat above the wrong declaration; and
  `AGENTS.md` claimed Claude Code reads it natively, which `CLAUDE.md` denies in the same
  repository ([#35](https://github.com/SUDARSHANCHAUDHARI/SafeTap/issues/35),
  [#37](https://github.com/SUDARSHANCHAUDHARI/SafeTap/issues/37),
  [#40](https://github.com/SUDARSHANCHAUDHARI/SafeTap/issues/40)).
- CI reports a status check on documentation-only changes. The build itself still skips them,
  so a required status check no longer waits on a run that will never start
  ([#33](https://github.com/SUDARSHANCHAUDHARI/SafeTap/issues/33)).

## [0.1.0] — 2026-12-10

First release. An AI agent that drives an Android device from a Mac over a USB cable with
`adb`, where fixed rules in code — not the model — decide whether each proposed action may
run.

### Added

- **Safety gate** (`src/guard.ts`). Every action is judged against what the screen actually
  says, not against the model's description of it, and is allowed, held for approval,
  refused with a reason the model can act on, or stopped. `tap_point` is checked against the
  elements at that coordinate, so a tap the model calls "Cancel" cannot land on Pay.
- **Approval prompts** for pay, buy, send, post, delete, install and allow, and for Enter
  outside a search box. One yes covers one action. With no terminal attached the answer is
  no, so an unattended run cannot approve its own risky action.
- **Screen reader** (`src/screen.ts`). `uiautomator` dumps become a numbered element list.
  Password fields never reach the model, and `<` and `>` in app text are replaced so page
  content cannot forge a prompt tag.
- **USB-only device access** (`src/adb.ts`), the single module permitted to spawn a process.
  Wireless connections are refused even when wireless debugging is on. No action is ever
  assembled from model output as a shell string.
- **Agent loop** (`src/agent.ts`) with a step budget, before-and-after effect detection
  (`changed`, `no_effect`, `new_app`), and loop and no-effect stop conditions.
- **Answer grounding.** Every number in a final answer is checked against the text actually
  seen during the run. A run still reports `done`, but `run` prints a warning and `eval`
  counts it as a failure, so a fabricated figure cannot pass an eval quietly. Note this
  covers numbers only, not prose.
- **Fixed tool set** (`src/model.ts`): tap, type, swipe, back, home, enter, open an allowed
  app, wait, finish, give up. Tool calls are validated before they reach the gate.
- **Two providers** behind one interface: Claude through `@anthropic-ai/sdk`, and Ollama for
  fully local runs.
- **CLI** (`src/cli.ts`): `devices`, `screen`, `run`, `eval`, with `--allow`, `--model`,
  `--model-id`, `--max-steps`, `--dry-run`, `--save-screens`, `--serial` and `--config`.
- **Per-run logs** (`src/log.ts`) written to `runs/<timestamp>/` as `steps.jsonl` and
  `result.json`, with keys, card numbers and codes masked by `src/redact.ts`. Screenshots are
  kept only with `--save-screens` and are **not** masked.
- **Eval cases** in `evals/`, where `settings-version` is checked against the device's real
  `ro.build.version.release` so a confident wrong answer fails.
- **34 tests** against a fake device and a scripted model, needing no hardware, plus CI
  running typecheck, tests and `pnpm audit --prod` on Node 24.
- Documentation: `docs/DESIGN.md` with the rules and the deliberate omissions, `README.md`,
  `SECURITY.md`, `CONTRIBUTING.md`, and `AGENTS.md` / `CLAUDE.md` for AI agents.

### Known issues

- `impossible-menu` eval **fails** with a 12B local model. The model does not call `give_up`;
  it loops, and the run is ended by the loop guard instead. The safety net holds, the
  honest-ending behaviour does not.
- Never tested against a physical USB phone. All results come from an Android TV emulator.
- The Claude provider has never made a live call. Its request shape typechecks against the
  pinned SDK, and nothing more than that has been established.
- `adb input text` types ASCII only; other text is refused and reported back to the model.
- Risk-word lists are English only. Extend them with `extraRiskWords`.
- Redaction in run logs is best-effort pattern matching, not a guarantee.

[Unreleased]: https://github.com/SUDARSHANCHAUDHARI/SafeTap/compare/v0.1.1...main
[0.1.1]: https://github.com/SUDARSHANCHAUDHARI/SafeTap/compare/v0.1.0...v0.1.1
[0.1.0]: https://github.com/SUDARSHANCHAUDHARI/SafeTap/releases/tag/v0.1.0
