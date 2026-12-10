import assert from "node:assert/strict";
import { test } from "node:test";
import { toAction } from "../src/model.ts";

test("model: tool calls are validated", () => {
  assert.deepEqual(toAction("tap", { ref: "@e3" }), { type: "tap", ref: "@e3" });
  assert.equal(typeof toAction("tap", { ref: "e3" }), "string");
  assert.equal(typeof toAction("open_app", { package: "com.x; reboot" }), "string");
  assert.equal(typeof toAction("wait", { seconds: 30 }), "string");
  assert.equal(typeof toAction("shell", { cmd: "ls" }), "string");
});
