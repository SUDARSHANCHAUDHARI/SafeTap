# SafeTap design

SafeTap runs on a Mac and drives an Android phone over a USB cable with `adb`. An AI model picks one action per step. Fixed rules in code decide whether that action may run.

These rules came from studying [Mika](https://github.com/wangzan101/Mika), an on-device Android agent (Apache-2.0). No Mika code is used. Mika showed what works; its gaps showed what to avoid.

## The loop

1. Read the screen with `uiautomator dump`.
2. Check the screen: password field, code or captcha words, or an app that is not allowed → stop.
3. Send the model the task, a short history, and the numbered element list. Add a screenshot only when the layout is hard to read.
4. The model calls exactly one tool.
5. Check the action with fixed rules: allow, ask the owner, refuse, or stop.
6. Do it, wait, read the screen again, and compare before and after.
7. Record the effect ("changed", "no_effect", "new_app") in the history the model sees next.

## Do

Screen reading
- Keep only named or tappable elements, numbered `@e1`, `@e2`… Positions on a 0-999 grid.
- Name an unnamed button from its children's text.
- Never show password fields or their text.
- Screenshot only when the layout is poor or empty.
- App text can't forge prompt tags: `<` and `>` are replaced before the model sees it.

Acting
- Fixed actions only: tap, tap_point, type_text, swipe, back, home, enter, open_app, wait, finish, give_up.
- No shell command is ever built from model output. Package names are checked with a pattern. Typed text is quoted and limited to ASCII.
- Tap by ref. A ref that is not on the current screen is refused, never guessed.
- tap_point is refused while the layout is readable.
- Back falls back to the app's own back arrow if the key does nothing.

Stopping
- Warn after 2 actions with no effect, stop after 5.
- Warn after visiting the same screen 3 times, stop at 5.
- Stop after 4 refused or invalid actions in a row.
- Step limit (default 25, max 60). Reminders at half and three quarters of the budget; on the last step only `finish` or `give_up` runs. `give_up` is an honest ending.

Safety gate (code, not the model)
- Ask before taps whose label means pay, buy, order, send, post, delete, remove, uninstall, install, allow, and similar.
- Ask before a plain OK/Confirm when the screen shows money.
- Ask before Enter outside a search box.
- One approval covers one action. Nothing is "approved for the whole task".
- No terminal to ask on means no.
- On the home screen the agent may only open an allowed app, go `back`, go `home`, `wait`, `finish` or `give_up`. Tapping, swiping, typing and Enter are refused there, and the refusal names every action that is allowed (`HOME_ALLOWED` in `src/guard.ts`).

Records
- `runs/<time>/steps.jsonl` and `result.json`, with keys, card numbers and codes masked.
- Screenshots only with `--save-screens`.
- `finish` answers are checked: every number in the answer must have appeared on a screen.

## Don't

- No shell access, no raw `adb shell`.
- No "autonomous mode" that skips the gate.
- No wireless debugging: SafeTap refuses devices not on USB.
- No app on the phone, no hidden virtual screen.
- No stored PIN, no automatic SMS codes, no unlocking.
- No tap replay by screen position, no phone-maker hacks, no human-like pacing.
- No self-learning until the eval set is larger.

## Known limits

- `adb input text` types ASCII only.
- Some apps (Flutter, games, WeChat-style custom drawing) give an empty layout. SafeTap then sends a screenshot, so the model needs vision.
- A screenshot sent to a cloud model is not masked. Use Ollama to keep everything on your Mac.
- Word lists are English. Add your own with `extraRiskWords`.
