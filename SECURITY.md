# Security Policy

## What SafeTap is, in security terms

SafeTap drives an Android device from a Mac over a USB cable using `adb`. Nothing is
installed on the device. By design it:

- Refuses any device that is not connected by USB. Wireless debugging is rejected even when
  it is switched on.
- Gives the model no shell. The model may only call a fixed set of actions (tap, type,
  swipe, back, home, enter, open an allowed app, wait, finish, give up), and no action is
  ever built from model output as a shell string.
- Decides what may run in code, not in the prompt. Pay, buy, send, post, delete, install
  and similar labels need a human "y" for that one action, and nothing is ever approved for
  a whole task.
- Hands control back on password, verification-code, captcha and card screens rather than
  attempting them.
- Treats on-screen text as data. Angle brackets are replaced before the model sees anything,
  so app or web content cannot forge a prompt tag.
- Stops on its own when stuck: repeated no-effect actions, repeated screens, or repeated
  refusals end the run.

## Operator responsibilities

- **The allow list is the boundary.** SafeTap stops when the device ends up in an app you did
  not list, but a broad allow list is a broad grant. List only what the task needs.
- **Approval prompts are the other boundary.** They are answered on a terminal, and with no
  terminal attached the answer is always no. Do not wire an automatic "yes" around them.
- **Run logs stay local.** `runs/` holds `steps.jsonl` and `result.json` per run. Text is
  passed through a redactor that masks API keys, card numbers and verification codes, but
  redaction is best-effort pattern matching, not a guarantee. `runs/` is git-ignored — keep
  it that way.
- **Screenshots are not redacted.** They are only written with `--save-screens`, and a
  screenshot sent to a cloud model is sent as-is. Use the Ollama provider if nothing may
  leave your machine.
- **A connected device is a trusted device.** USB debugging authorises the host completely.
  Unplug the cable when you are done.

## Reporting a vulnerability

Please report privately, not as a public issue: open a report through GitHub's private
vulnerability reporting on this repository
(**Security → Report a vulnerability**).

Include what you did, what happened, and what you expected. A proof of concept against an
emulator is ideal. Please do not test against anyone else's device.

I maintain this in my own time, so I cannot promise a response time, but I will acknowledge
a genuine report and say plainly whether I intend to fix it.

## Not a guarantee

SafeTap is version 0.1 and the safety rules are deliberately blunt. The risk-word lists are
English only, the layout reader fails on apps that draw their own UI, and a determined
mistake by the model on a screen whose labels do not match its behaviour can still get
through. Nothing here replaces watching what it does.
