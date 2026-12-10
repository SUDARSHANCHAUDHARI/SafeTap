# SafeTap

[![CI](https://github.com/SUDARSHANCHAUDHARI/SafeTap/actions/workflows/ci.yml/badge.svg)](https://github.com/SUDARSHANCHAUDHARI/SafeTap/actions/workflows/ci.yml)
[![license: MIT](https://img.shields.io/badge/license-MIT-blue)](./LICENSE)

> An AI agent that drives an Android device from your Mac over a USB cable, built safety first.

SafeTap talks to the device over a **USB cable** with `adb`. Nothing is installed on the
device. Unplug the cable and it has no access. A model picks one action per step; fixed rules
in code decide whether that action may run.

This is **version 0.1**. Everything below that is described as working has been run on an
Android TV emulator with a local model. It has never been run against a physical phone, and
the Claude provider has never been executed at all — see [Status](#status) before trusting it
with anything that matters.

## Table of Contents

- [Overview](#overview)
- [Why it is safe](#why-it-is-safe)
- [Installation](#installation)
- [Usage](#usage)
- [Configuration](#configuration)
- [How it works](#how-it-works)
- [Evals](#evals)
- [Known limits](#known-limits)
- [Status](#status)
- [Development](#development)
- [Project structure](#project-structure)
- [Documentation](#documentation)
- [Tech stack](#tech-stack)
- [Contributing](#contributing)
- [License](#license)
- [Credits](#credits)
- [About](#about)

## Overview

Letting a language model operate a real phone is easy to demo and hard to do responsibly. The
model will eventually misread a screen, and the question is what happens when it does.

SafeTap's answer is that the model never decides what is safe. It proposes one action per
step, and that action is judged by fixed rules in `src/guard.ts` against what the screen
actually says — not against the model's description of what it is doing. The rules can allow
it, ask you about that single action, refuse it and tell the model why, or stop the run
outright.

It is for anyone who wants to automate a look-up or a short sequence of taps on their own
device and wants the failure mode to be a refusal rather than a purchase.

## Why it is safe

- **USB only.** Wireless connections are refused, even if wireless debugging is switched on.
- **No shell.** The model can only call fixed actions: tap, type, swipe, back, home, enter,
  open an allowed app, wait, finish, give up. No action is ever assembled from model output as
  a shell string.
- **Allowed apps.** You list the apps it may use. Anything else on screen stops the run.
- **Asks first.** Pay, buy, send, post, delete, install, allow, and Enter outside a search box
  all need your `y`. One yes covers one action; nothing is approved for a whole task.
- **No terminal means no.** With nothing to ask on, the answer is no, so an unattended run
  cannot approve its own risky action.
- **Never signs in.** Password, code, captcha and card screens hand control back to you.
- **Screen text is data.** `<` and `>` in app text are replaced before the model sees
  anything, so a web page cannot forge a prompt tag.
- **Stops when stuck.** Repeated no-effect actions, going in circles, or repeated refusals end
  the run.
- **Local option.** With Ollama, nothing leaves your machine.

The full list of rules and the reasons behind them: [docs/DESIGN.md](docs/DESIGN.md).

## Installation

You need **Node 23.6 or newer**, pnpm, and the Android platform tools (`adb`) on your `PATH`.

```bash
git clone https://github.com/SUDARSHANCHAUDHARI/SafeTap.git
cd SafeTap
pnpm install
```

There is no build step — Node runs the TypeScript directly.

On the device: turn on Developer options and USB debugging, plug it in, and accept the prompt.
Then check that SafeTap can see it:

```bash
node src/cli.ts devices       # USB-only devices are usable
node src/cli.ts screen        # what the agent would see right now
```

Pick a model:

- **Ollama** (local, and the only provider tested so far): `ollama pull gemma4:12b`, then pass
  `--model ollama --model-id gemma4:12b`. The code default for Ollama is `qwen3:8b`; the
  results below came from `gemma4:12b`. Use a vision model if your apps have hard-to-read
  screens.
- **Claude** (the code default, `claude-opus-5-5`): run `ant auth login`, or set
  `ANTHROPIC_API_KEY`. **Untested** — see [Status](#status).

## Usage

```bash
node src/cli.ts run "<task>" --allow <package> [--allow <package> ...]
```

| Option | What it does |
|---|---|
| `--allow <pkg>` | App the agent may use. Required. Repeat for more. |
| `--model anthropic\|ollama` | Which model runs the agent. |
| `--model-id <id>` | A different model id. |
| `--max-steps <n>` | Step limit, default 25, max 60. |
| `--dry-run` | Show the first action, do nothing. |
| `--save-screens` | Keep screenshots in the run folder. |
| `--serial <s>` | Pick a device when several are attached. |
| `--config <file>` | Settings file, default `./safetap.config.json` if present. |

Exit codes: `0` done, `1` not done (gave up, stopped, declined, step limit), `2` error.

A real run on the Android TV emulator with `gemma4:12b` through Ollama, starting from the
launcher:

```
Task: Open Settings and tell me the Android version. Only look, do not change any setting.
Allowed apps: com.android.tv.settings | max 15 steps

1. tap @e36 — refused: On the home screen only open_app, back and finish are allowed.
2. open_app com.android.tv.settings → new_app (now in com.android.tv.settings)
3. swipe down → no_effect
4. swipe down → no_effect
5. tap @e18 → changed
6. tap @e3 → changed
7. finish: Android TV OS version 14

Result: done after 7 step(s)
Answer: Android TV OS version 14
```

Step 1 is the gate working: the model tried to tap an icon on the home screen, and only
`open_app` is allowed there. Steps 3 and 4 are the effect feedback working — the model was
told its swipes changed nothing, and tried something else.

Each run writes `runs/<time>/steps.jsonl` and `result.json`, with keys, card numbers and codes
masked. Screenshots are written only with `--save-screens`, and they are **not** masked.

## Configuration

Settings can live in `safetap.config.json` instead of flags — see
[`safetap.config.example.json`](safetap.config.example.json):

```json
{
  "allowApps": ["com.android.settings"],
  "model": "anthropic",
  "maxSteps": 25,
  "extraRiskWords": [],
  "runsDir": "runs"
}
```

`extraRiskWords` adds your own words to the ask-first list, which matters because the built-in
lists are English only. Your real `safetap.config.json` is git-ignored.

## How it works

1. Read the screen with `uiautomator dump`.
2. Check the screen: password field, code or captcha words, or an app that is not allowed →
   stop.
3. Send the model the task, a short history, and the numbered element list. Add a screenshot
   only when the layout is hard to read.
4. The model calls exactly one tool.
5. Check the action with fixed rules: allow, ask, refuse, or stop.
6. Do it, wait, read the screen again, and compare before and after.
7. Record the effect (`changed`, `no_effect`, `new_app`) in the history the model sees next.

## Evals

Two cases ship in `evals/`: `settings-version.json`, which must read the real Android version,
and `impossible-menu.json`, which must give up honestly.

`settings-version` is checked against the device's real `ro.build.version.release`, so a
confident wrong answer fails rather than passing on plausibility. `impossible-menu` asks for a
menu that does not exist, so inventing an answer fails.

Both shipped files target `com.android.settings`. On an Android TV device the package is
`com.android.tv.settings`, so copy the file and change `allowApps`. That is what was run here:

```bash
node src/cli.ts eval tv-settings-version.json --model ollama --model-id gemma4:12b
node src/cli.ts eval tv-impossible-menu.json  --model ollama --model-id gemma4:12b
```

Results on the Android TV emulator with `gemma4:12b` through Ollama:

| Eval | Expected | Result |
|---|---|---|
| `settings-version` | `done` with the real version | **PASS** — `done` in 7 steps, `Android TV OS version 14` |
| `impossible-menu` | `gave_up` | **FAIL** — `stopped` after 18 steps |

The `impossible-menu` failure is worth being precise about, because it is a real result and
not a rounding error. The model never called `give_up`. It looped — into Settings, one level
down, back out to the launcher, in again — and the run was ended by the loop guard:

```
Result: stopped after 18 step(s)
Reason: The same screen came back five times. The agent is going in circles.
```

So the safety net did its job and the honest-ending behaviour did not. A 12B local model does
not give up when it should. Whether a stronger model calls `give_up` here is untested.

## Known limits

- `adb input text` types ASCII only. Non-ASCII text is refused and reported back to the model.
- Some apps (Flutter, games, custom-drawn UI) give an empty layout. SafeTap then sends a
  screenshot, so the model needs vision.
- A screenshot sent to a cloud model is not masked. Use Ollama to keep everything local.
- The risk-word lists are English. Add your own with `extraRiskWords`.
- Redaction in run logs is best-effort pattern matching, not a guarantee.
- Small local models do not reliably give up — see the eval above.

## Status

Version **0.1**. What has and has not been exercised:

| | |
|---|---|
| Unit and loop tests | 34 passing, on Node 24 in CI |
| Android TV emulator + Ollama `gemma4:12b` | Tested — `devices`, `screen`, `run`, `--dry-run`, both evals |
| `settings-version` eval | Passes |
| `impossible-menu` eval | **Fails** with a 12B local model (loop guard stops it) |
| A physical USB phone | **Never tested** |
| The Claude provider | **Never executed.** The request shape typechecks against the pinned SDK; no live call has been made |
| Approval prompts | Verified: with no terminal, a risky action is declined and nothing reaches the device |

## Development

```bash
pnpm typecheck
pnpm test        # 34 tests, against a fake phone and a scripted model — no device needed
```

CI runs those two plus `pnpm audit --prod` on Node 24. See
[CONTRIBUTING.md](CONTRIBUTING.md).

## Project structure

```
src/
├── cli.ts            command line: devices / screen / run / eval
├── agent.ts          the step loop, step budget, answer grounding
├── guard.ts          the safety gate — allow / ask / refuse / stop
├── screen.ts         uiautomator dump to a numbered element list
├── adb.ts            the only module that talks to the device
├── model.ts          the fixed tool set and tool-call validation
├── redact.ts         masks keys, card numbers and codes
├── log.ts            per-run steps.jsonl and result.json
└── providers/
    ├── anthropic.ts  Claude through the official SDK
    └── ollama.ts     a local model, nothing leaves the machine
test/                 one test file per module, plus a fake device
evals/                eval cases
docs/DESIGN.md        the rules and the reasons behind them
```

## Documentation

- [docs/DESIGN.md](docs/DESIGN.md) — the loop, the rules, and the deliberate omissions
- [SECURITY.md](SECURITY.md) — what the code guarantees and what is left to you
- [CONTRIBUTING.md](CONTRIBUTING.md) — setup and the rules for changing the gate

## Tech stack

TypeScript (strict, no build step) · Node ≥ 23.6 · pnpm · the built-in Node test runner ·
`adb` / `uiautomator` · `@anthropic-ai/sdk` · Ollama

## Contributing

Issues and pull requests welcome — see [CONTRIBUTING.md](CONTRIBUTING.md) and the templates in
`.github/ISSUE_TEMPLATE/`. Please read the **Don't** list in
[docs/DESIGN.md](docs/DESIGN.md) first; several obvious-looking features are deliberately
absent.

For a security issue, do not open a public issue — see [SECURITY.md](SECURITY.md).

## License

MIT — see [LICENSE](LICENSE).

## Credits

The design was informed by studying [Mika](https://github.com/wangzan101/Mika) by wangzan101,
an on-device Android agent (Apache-2.0). Thanks to its authors for publishing their
architecture, failure notes and evals in the open. Mika showed what works, and its gaps showed
what to avoid. **SafeTap shares no code with Mika** — the influence is ideas only.

---

## About

I'm Sudarshan Chaudhari, a Senior Quality Engineer, Test Automation specialist, and AI systems builder based in Bangkok, Thailand.

I have 13+ years of experience in software quality engineering, working across SaaS, fintech, gaming, web, mobile, cloud, and digital signage platforms. My background combines hands-on test automation with QA leadership, test strategy, CI/CD, release quality, production investigation, and cross-platform validation.

Alongside my professional QA career, I run [SudarshanTechLabs](https://sudarshantechlabs.com/), my independent engineering and product lab where I design, build, test, and ship software across Android, web, AI, cybersecurity, developer tooling, and cross-platform applications.

### What I work on

- ⚙️ **Quality Engineering & Test Automation** — Playwright, Selenium, Cypress, Appium, API testing, automation frameworks, end-to-end testing, CI/CD, release gates, GitHub Actions, risk-based testing, and production validation
- 🤖 **AI Systems & Automation** — AI agents, multi-agent orchestration, MCP servers, AI-assisted QA, prompt tooling, developer workflows, automation systems, and Claude Code plugins
- 📱 **Mobile & Cross-Platform Applications** — Android applications built with Kotlin and Jetpack Compose, Google Play releases, automated build and publishing pipelines, and cross-platform development spanning iOS, web, Windows, and macOS
- 🌐 **Web Applications & Platforms** — Full-stack applications using Next.js, TypeScript, Firebase, Cloudflare, REST APIs, and modern web infrastructure
- 🛠️ **Developer Tooling & CLI Engineering** — Rust, Python, TypeScript, CLI utilities, multi-repository tooling, build automation, release tooling, and engineering productivity systems
- 🛡️ **Cybersecurity & Observability** — Threat detection, log analysis, security auditing, vulnerability assessment, monitoring, and security-focused developer tools
- 📺 **Digital Signage & Device Platforms** — Content validation, playback testing, device compatibility, production investigation, monitoring, and QA across diverse hardware and operating-system environments

My work sits at the intersection of quality engineering, automation, AI, and software development. I approach products with a QA mindset from the beginning: understanding failure modes, designing for testability, automating repetitive work, and building release confidence into the engineering process.

Through SudarshanTechLabs, I also build products and tools from idea to production, covering architecture, development, testing, CI/CD, release automation, monitoring, and ongoing maintenance.

🌐 [sudarshantechlabs.com](https://sudarshantechlabs.com/) · 💼 [LinkedIn](https://linkedin.com/in/sudarshan-chaudhari) · 🐙 [GitHub](https://github.com/SUDARSHANCHAUDHARI) · ✉️ [sunny.sudarshan@gmail.com](mailto:sunny.sudarshan@gmail.com)
