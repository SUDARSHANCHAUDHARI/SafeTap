import assert from "node:assert/strict";
import { test } from "node:test";
import { inputTextArg, parseDevices, shellQuote } from "../src/adb.ts";

test("adb: text quoting and device parsing", () => {
  assert.equal(shellQuote("it's"), `'it'\\''s'`);
  assert.equal(inputTextArg("hello world; rm -rf /"), `'hello%sworld;%srm%s-rf%s/'`);
  assert.throws(() => inputTextArg("héllo"));
  assert.throws(() => inputTextArg("x".repeat(501)));
  const list = parseDevices(
    "List of devices attached\nR58N  device usb:1-1 product:x model:SM_A52 device:a\n192.168.1.5:5555  device product:y model:Pixel_8\nemulator-5554  device product:sdk model:sdk_gphone\nZX1  unauthorized usb:2-1\n",
  );
  assert.deepEqual(
    list.map((d) => [d.serial, d.usb]),
    [["R58N", true], ["192.168.1.5:5555", false], ["emulator-5554", true]],
  );
});
