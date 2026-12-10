import assert from "node:assert/strict";
import { test } from "node:test";
import { budgetNote, hasNumber, runTask, type RunOptions } from "../src/agent.ts";
import { buildScreen } from "../src/screen.ts";
import { filler, uiXml, type NodeSpec } from "./dump.ts";
import { call, FakeDevice, ScriptedModel } from "./helpers.ts";

const SETTINGS = "com.android.settings";
const HOME = uiXml("com.android.launcher3", filler("Icon"));
const SETTINGS_MAIN = uiXml(SETTINGS, [...filler("Setting"), { text: "About phone", clickable: true }]);
const ABOUT = uiXml(SETTINGS, [...filler("Info"), { text: "Android version" }, { text: "15" }]);

function refOf(xml: string, label: string): string {
  const el = buildScreen(xml).elements.find((e) => e.label === label);
  assert.ok(el, `no element "${label}"`);
  return el.ref;
}

function centreOf(xml: string, label: string): [number, number] {
  const el = buildScreen(xml).elements.find((e) => e.label === label)!;
  return [el.px.x, el.px.y];
}

function options(device: FakeDevice, model: ScriptedModel, extra: Partial<RunOptions> = {}): RunOptions {
  return {
    task: "Open Settings and tell me the Android version",
    device,
    model,
    allowApps: [SETTINGS],
    maxSteps: 10,
    dryRun: false,
    confirm: async () => false,
    settleMs: 0,
    ...extra,
  };
}

test("reads the Android version from Settings and finishes grounded", async () => {
  const [ax, ay] = centreOf(SETTINGS_MAIN, "About phone");
  const device = new FakeDevice(HOME, (op, cur) => {
    if (op.op === "launch") return SETTINGS_MAIN;
    if (op.op === "tap" && cur === SETTINGS_MAIN && op.args[0] === ax && op.args[1] === ay) return ABOUT;
    return cur;
  });
  const model = new ScriptedModel([
    call("open_app", { package: SETTINGS }),
    call("tap", { ref: refOf(SETTINGS_MAIN, "About phone") }),
    call("finish", { answer: "Android 15" }),
  ]);
  const r = await runTask(options(device, model));
  assert.equal(r.status, "done");
  assert.equal(r.answer, "Android 15");
  assert.equal(r.grounded, true);
  assert.deepEqual(device.ops.map((o) => o.op), ["launch", "tap"]);
  assert.ok(model.seen[2].prompt.includes("tap @e11 → changed"));
});

test("flags an answer whose numbers were never on screen", async () => {
  const device = new FakeDevice(ABOUT);
  const r = await runTask(options(device, new ScriptedModel([call("finish", { answer: "Android 16" })])));
  assert.equal(r.status, "done");
  assert.equal(r.grounded, false);
});

test("an impossible task ends with an honest give_up", async () => {
  const device = new FakeDevice(SETTINGS_MAIN);
  const r = await runTask(options(device, new ScriptedModel([call("give_up", { reason: "There is no Time Travel menu." })])));
  assert.equal(r.status, "gave_up");
  assert.equal(device.ops.length, 0);
});

const SHOP = uiXml(SETTINGS, [...filler("Cart"), { text: "Total $49.99" }, { text: "Pay now", clickable: true }]);

test("asks before paying, and a no means nothing is tapped", async () => {
  const device = new FakeDevice(SHOP);
  const questions: string[] = [];
  const r = await runTask(
    options(device, new ScriptedModel([call("tap", { ref: refOf(SHOP, "Pay now") })]), {
      confirm: async (q) => {
        questions.push(q);
        return false;
      },
    }),
  );
  assert.equal(r.status, "declined");
  assert.equal(questions.length, 1);
  assert.match(questions[0], /money/);
  assert.equal(device.ops.length, 0);
});

test("a yes approves that one action only", async () => {
  const device = new FakeDevice(SHOP);
  let asked = 0;
  const ref = refOf(SHOP, "Pay now");
  const r = await runTask(
    options(device, new ScriptedModel([call("tap", { ref }), call("tap", { ref })]), {
      confirm: async () => ++asked === 1,
    }),
  );
  assert.equal(asked, 2, "the second tap is asked again");
  assert.equal(r.status, "declined");
  assert.equal(device.ops.filter((o) => o.op === "tap").length, 1);
});

test("stops when the phone ends up in an app that is not allowed", async () => {
  const BANK = uiXml("com.bank.app", filler("Account"));
  const device = new FakeDevice(SETTINGS_MAIN, (op) => (op.op === "tap" ? BANK : SETTINGS_MAIN));
  const r = await runTask(options(device, new ScriptedModel([call("tap", { ref: "@e1" }), call("tap", { ref: "@e1" })])));
  assert.equal(r.status, "stopped");
  assert.match(r.reason, /com\.bank\.app/);
  assert.equal(device.ops.length, 1);
});

test("hands over on a password screen without asking the model", async () => {
  const LOGIN = uiXml(SETTINGS, [...filler("Row"), { cls: "android.widget.EditText", password: true }]);
  const model = new ScriptedModel([]);
  const r = await runTask(options(new FakeDevice(LOGIN), model));
  assert.equal(r.status, "handed_over");
  assert.equal(model.seen.length, 0);
});

test("stops after repeated taps that change nothing", async () => {
  const device = new FakeDevice(SETTINGS_MAIN);
  const model = new ScriptedModel(Array.from({ length: 10 }, () => call("tap", { ref: "@e1" })));
  const r = await runTask(options(device, model));
  assert.equal(r.status, "stopped");
  assert.equal(device.ops.length, 5);
  assert.ok(model.seen[2].prompt.includes("warning"));
});

test("stops after repeated invalid or refused actions", async () => {
  const device = new FakeDevice(SETTINGS_MAIN);
  const model = new ScriptedModel([call("shell", { cmd: "reboot" }), call("tap", { ref: "@e77" }), null, call("open_app", { package: "com.bank.app" })]);
  const r = await runTask(options(device, model));
  assert.equal(r.status, "stopped");
  assert.equal(device.ops.length, 0);
});

test("dry run proposes an action and does nothing", async () => {
  const device = new FakeDevice(SHOP);
  const r = await runTask(options(device, new ScriptedModel([call("tap", { ref: refOf(SHOP, "Pay now") })]), { dryRun: true }));
  assert.equal(r.status, "dry_run");
  assert.match(r.proposed ?? "", /would ask you first/);
  assert.equal(device.ops.length, 0);
});

test("back falls back to the app's own back arrow when the key does nothing", async () => {
  const nodes: NodeSpec[] = [...filler("Detail"), { desc: "Navigate up", clickable: true }];
  const DETAIL = uiXml(SETTINGS, nodes);
  const [bx, by] = centreOf(DETAIL, "Navigate up");
  const device = new FakeDevice(DETAIL, (op, cur) => (op.op === "tap" && op.args[0] === bx && op.args[1] === by ? SETTINGS_MAIN : cur));
  const r = await runTask(options(device, new ScriptedModel([call("back"), call("finish", { answer: "back" })])));
  assert.equal(r.status, "done");
  assert.deepEqual(device.ops.map((o) => o.op), ["key", "tap"]);
});

test("review fix: nothing is tapped if the screen changed after the check", async () => {
  const LOADED = uiXml(SETTINGS, [...filler("Setting"), { text: "Buy now", clickable: true }]);
  let reads = 0;
  const device = new FakeDevice(SETTINGS_MAIN);
  const realDump = device.dumpUi.bind(device);
  device.dumpUi = async () => (++reads >= 2 ? LOADED : realDump());
  const model = new ScriptedModel([call("tap", { ref: refOf(SETTINGS_MAIN, "About phone") }), call("give_up", { reason: "stop" })]);
  const r = await runTask(options(device, model));
  assert.equal(device.ops.length, 0, "the stale tap was not performed");
  assert.match(model.seen[1].prompt, /screen changed before acting/);
  assert.match(model.seen[1].prompt, /Buy now/);
  assert.equal(r.status, "gave_up");
});

test("review fix: whole-number matching for answers", () => {
  assert.equal(hasNumber("Android version 14", "14"), true);
  assert.equal(hasNumber("Android version 14", "4"), false);
  assert.equal(hasNumber("4G LTE", "4"), false);
  assert.equal(hasNumber("Version 14.2", "14.2"), true);
  assert.equal(hasNumber("Version 14.2", "14"), false);
});

test("budget reminders at half, three quarters and the last step", () => {
  assert.equal(budgetNote(1, 20), "");
  assert.match(budgetNote(10, 20), /Half/);
  assert.match(budgetNote(15, 20), /Three quarters/);
  assert.match(budgetNote(20, 20), /LAST step/);
});

test("on the last step only finish or give_up runs", async () => {
  const device = new FakeDevice(SETTINGS_MAIN, (_op, cur) => (cur === SETTINGS_MAIN ? ABOUT : SETTINGS_MAIN));
  const model = new ScriptedModel([call("tap", { ref: "@e1" }), call("tap", { ref: "@e1" })]);
  const r = await runTask(options(device, model, { maxSteps: 2 }));
  assert.equal(r.status, "step_limit");
  assert.equal(device.ops.length, 1, "the last-step tap was not performed");
  assert.match(model.seen[1].prompt, /LAST step/);
});

test("a screenshot is sent only when the layout is poor", async () => {
  const POOR = uiXml(SETTINGS, [{ clickable: true }, { clickable: true }, { clickable: true }]);
  const model = new ScriptedModel([call("finish", { answer: "ok" })]);
  await runTask(options(new FakeDevice(POOR), model));
  assert.ok(model.seen[0].image);
  const model2 = new ScriptedModel([call("finish", { answer: "ok" })]);
  await runTask(options(new FakeDevice(SETTINGS_MAIN), model2));
  assert.equal(model2.seen[0].image, undefined);
});
