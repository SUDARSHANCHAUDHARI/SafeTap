import { execFile } from "node:child_process";
import type { Device } from "./types.ts";

const KEYCODES = { back: 4, home: 3, enter: 66 } as const;
const PACKAGE = /^[A-Za-z][\w]*(\.[A-Za-z][\w]*)+$/;
const DUMP_PATH = "/sdcard/safetap_dump.xml";

function runAdb(bin: string, args: string[]): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    execFile(bin, args, { encoding: "buffer", maxBuffer: 64 * 1024 * 1024, timeout: 20_000 }, (err, stdout, stderr) => {
      if (err) reject(new Error(`adb ${args.slice(2, 4).join(" ")} failed: ${stderr.toString().trim() || err.message}`));
      else resolve(stdout);
    });
  });
}

/** Quote one argument for the phone's shell. */
export function shellQuote(value: string): string {
  return `'${value.replace(/'/g, `'\\''`)}'`;
}

/** `input text` only takes printable ASCII, and a space has to be sent as %s. */
export function inputTextArg(text: string): string {
  if (text.length > 500) throw new Error("Text is longer than 500 characters.");
  if (!/^[\x20-\x7E]*$/.test(text)) throw new Error("Only plain ASCII text can be typed over ADB.");
  return shellQuote(text.replace(/ /g, "%s"));
}

export function validPackage(pkg: string): boolean {
  return PACKAGE.test(pkg);
}

export interface AttachedDevice {
  serial: string;
  usb: boolean;
  model: string;
}

/** Parse `adb devices -l`. A device counts as wired only if adb reports a USB port, or it is a local emulator. */
export function parseDevices(output: string): AttachedDevice[] {
  const list: AttachedDevice[] = [];
  for (const line of output.split("\n").slice(1)) {
    const parts = line.trim().split(/\s+/);
    if (parts.length < 2 || parts[1] !== "device") continue;
    const serial = parts[0];
    const wireless = serial.includes(":") || serial.includes("._adb-tls");
    const usb = !wireless && (parts.some((p) => p.startsWith("usb:")) || /^emulator-\d+$/.test(serial));
    const model = parts.find((p) => p.startsWith("model:"))?.slice(6) ?? "";
    list.push({ serial, usb, model });
  }
  return list;
}

/** A phone attached by USB. Every command here is fixed; nothing passes a raw shell string through. */
export class Adb implements Device {
  readonly serial: string;
  private readonly bin: string;

  constructor(serial: string, bin = "adb") {
    this.serial = serial;
    this.bin = bin;
  }

  static async list(bin = "adb"): Promise<AttachedDevice[]> {
    return parseDevices((await runAdb(bin, ["devices", "-l"])).toString());
  }

  /** Pick the one USB device, refusing wireless connections. */
  static async connect(serial?: string, bin = "adb"): Promise<Adb> {
    const all = await Adb.list(bin);
    const wired = all.filter((d) => d.usb);
    if (serial) {
      const found = all.find((d) => d.serial === serial);
      if (!found) throw new Error(`No device ${serial}. Run: safetap devices`);
      if (!found.usb) throw new Error(`${serial} is not connected by USB. SafeTap only works over a cable.`);
      return new Adb(serial, bin);
    }
    if (wired.length === 0) throw new Error("No USB device found. Plug the phone in and allow USB debugging.");
    if (wired.length > 1) throw new Error(`More than one USB device. Pick one with --serial: ${wired.map((d) => d.serial).join(", ")}`);
    return new Adb(wired[0].serial, bin);
  }

  private run(args: string[]): Promise<Buffer> {
    return runAdb(this.bin, ["-s", this.serial, ...args]);
  }

  async dumpUi(): Promise<string> {
    await this.run(["shell", "uiautomator", "dump", DUMP_PATH]);
    const xml = (await this.run(["exec-out", "cat", DUMP_PATH])).toString("utf8");
    await this.run(["shell", "rm", "-f", DUMP_PATH]);
    return xml;
  }

  screencap(): Promise<Buffer> {
    return this.run(["exec-out", "screencap", "-p"]);
  }

  async tap(x: number, y: number): Promise<void> {
    await this.run(["shell", "input", "tap", String(Math.round(x)), String(Math.round(y))]);
  }

  async swipe(x1: number, y1: number, x2: number, y2: number, ms: number): Promise<void> {
    const n = [x1, y1, x2, y2, ms].map((v) => String(Math.round(v)));
    await this.run(["shell", "input", "swipe", ...n]);
  }

  async key(name: keyof typeof KEYCODES): Promise<void> {
    await this.run(["shell", "input", "keyevent", String(KEYCODES[name])]);
  }

  async inputText(text: string): Promise<void> {
    await this.run(["shell", "input", "text", inputTextArg(text)]);
  }

  async launch(pkg: string): Promise<void> {
    if (!validPackage(pkg)) throw new Error(`Not a package name: ${pkg}`);
    // Phone apps register LAUNCHER; Android TV apps register LEANBACK_LAUNCHER instead.
    for (const category of ["android.intent.category.LAUNCHER", "android.intent.category.LEANBACK_LAUNCHER"]) {
      const out = (
        await this.run(["shell", "cmd", "package", "resolve-activity", "--brief", "-a", "android.intent.action.MAIN", "-c", category, pkg])
      ).toString();
      const component = out.trim().split("\n").pop()?.trim() ?? "";
      if (component.startsWith(`${pkg}/`) && /^[\w.]+\/[\w.]+$/.test(component)) {
        await this.run(["shell", "am", "start", "-n", component]);
        return;
      }
    }
    throw new Error(`${pkg} has no launcher entry, or is not installed.`);
  }

  async homePackage(): Promise<string> {
    const out = (
      await this.run(["shell", "cmd", "package", "resolve-activity", "--brief", "-a", "android.intent.action.MAIN", "-c", "android.intent.category.HOME"])
    ).toString();
    const last = out.trim().split("\n").pop() ?? "";
    return last.split("/")[0].trim();
  }

  async androidRelease(): Promise<string> {
    return (await this.run(["shell", "getprop", "ro.build.version.release"])).toString().trim();
  }
}
