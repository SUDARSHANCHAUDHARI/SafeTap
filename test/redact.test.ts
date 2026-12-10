import assert from "node:assert/strict";
import { test } from "node:test";
import { redact } from "../src/redact.ts";

test("redact: keys, cards and codes", () => {
  assert.equal(redact("key sk-ant-api03-abcdefghijklmnop123"), "key [key]");
  assert.equal(redact("card 4111 1111 1111 1111 ok"), "card [card] ok");
  assert.equal(redact("Your verification code is 482913"), "Your verification code is [code]");
  assert.equal(redact("Android version 15"), "Android version 15");
});
