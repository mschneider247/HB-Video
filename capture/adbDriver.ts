// Low-level adb wrapper for driving the real HabitBeast app on an Android
// emulator/device and screen-recording it — the mechanism behind every
// capture/scenes/*.ts script. See ARCHITECTURE.md and the HB-Video plan
// ("Real App-Capture Marketing Pipeline") for the why.
import { execSync } from "child_process";
import * as fs from "fs";
import * as path from "path";

const PACKAGE_NAME = "com.socialsin.habitbeast";
const MAIN_ACTIVITY = `${PACKAGE_NAME}/.MainActivity`;

function findAdb(): string {
  const candidates = [
    "adb",
    process.env.ANDROID_HOME ? path.join(process.env.ANDROID_HOME, "platform-tools", "adb.exe") : "",
    process.env.LOCALAPPDATA ? path.join(process.env.LOCALAPPDATA, "Android", "Sdk", "platform-tools", "adb.exe") : "",
  ].filter(Boolean);
  for (const cmd of candidates) {
    try {
      execSync(`"${cmd}" version`, { stdio: "ignore" });
      return cmd;
    } catch { /* try next candidate */ }
  }
  throw new Error("adb not found — install Android SDK platform-tools and add to PATH, or set ANDROID_HOME.");
}

export const ADB_PATH = findAdb();

function adb(deviceSerial: string, args: string, opts: { timeoutMs?: number } = {}): string {
  return execSync(`"${ADB_PATH}" -s ${deviceSerial} ${args}`, {
    encoding: "utf-8",
    timeout: opts.timeoutMs,
  });
}

export function listDevices(): string[] {
  const out = execSync(`"${ADB_PATH}" devices`, { encoding: "utf-8" });
  return out.split("\n").slice(1)
    .map(line => line.trim().split(/\s+/)[0])
    .filter(id => id && !id.startsWith("*") && !id.startsWith("List"));
}

/** Picks the first attached device/emulator — fine while capture is a
 *  one-device-at-a-time, human-supervised workflow. Pass an explicit serial
 *  to every other function once more than one device is ever in play. */
export function pickDevice(): string {
  const devices = listDevices();
  if (devices.length === 0) {
    throw new Error("No adb devices found — start the emulator (or connect a device) first.");
  }
  return devices[0];
}

export function launchApp(deviceSerial: string): void {
  adb(deviceSerial, `shell am start -n ${MAIN_ACTIVITY}`);
}

export function forceStopApp(deviceSerial: string): void {
  adb(deviceSerial, `shell am force-stop ${PACKAGE_NAME}`);
}

export function tap(deviceSerial: string, x: number, y: number): void {
  adb(deviceSerial, `shell input tap ${Math.round(x)} ${Math.round(y)}`);
}

export function swipe(deviceSerial: string, x1: number, y1: number, x2: number, y2: number, durationMs = 300): void {
  adb(deviceSerial, `shell input swipe ${Math.round(x1)} ${Math.round(y1)} ${Math.round(x2)} ${Math.round(y2)} ${durationMs}`);
}

export function typeText(deviceSerial: string, text: string): void {
  // Android's `input text` chokes on spaces/most punctuation unless escaped;
  // %s is the one safe universal stand-in for a literal space.
  adb(deviceSerial, `shell input text "${text.replace(/ /g, "%s")}"`);
}

export function wait(ms: number): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, ms));
}

// ---------------------------------------------------------------------------
// UI tree resolution (testID -> tap) has moved to appiumDriver.ts.
// ---------------------------------------------------------------------------
// This module's own `resolveTestId`/`tapTestId` (built on `adb shell
// uiautomator dump`) are retired. Two real problems came up running them
// against actual capture scenes, both root-caused and worth remembering:
//
// 1. A parsing bug (fixed, but illustrates why raw XML scraping is fragile):
//    the node-matching regex only matched self-closing `<node .../>` tags.
//    Any TouchableOpacity wrapping a <Text> label — i.e. every real testID
//    target this project adds — renders as a non-self-closing parent node
//    containing that Text as a child, so the regex silently never matched
//    the one node that actually carried the testID.
// 2. A real, unfixed limitation even after (1): `uiautomator dump` (the CLI
//    tool) blocks until the window reports "idle", and several screens —
//    Home (background chain decoration, chip glow pulses, the monster
//    card's idle "breathe" loop) and even the quick-complete modal itself
//    (its chips appear to run a continuous decorative animation per
//    theme.ts's `chipBorderChase`) — don't reliably reach idle. Sometimes
//    dump succeeded in ~2s, sometimes it failed 8/8 retries in a row on the
//    identical screen. Disabling window_animation_scale/
//    transition_animation_scale/animator_duration_scale had no effect,
//    consistent with these being Reanimated-driven (Reanimated runs its own
//    UI-thread scheduler rather than riding the Android Animator APIs those
//    settings gate).
//
// Appium's UiAutomator2 driver solves (2) directly — it exposes
// `appium:waitForIdleTimeout`, which the raw CLI has no equivalent for — and
// sidesteps (1) by querying the accessibility tree through a real API
// instead of regex-scraping dumped XML. See appiumDriver.ts.

// ---------------------------------------------------------------------------
// Screen recording
// ---------------------------------------------------------------------------
// `adb shell screenrecord` blocks in the foreground until stopped, so it's
// launched backgrounded on-device (trailing `&` inside one shell string —
// the local adb command then returns immediately) and later stopped with a
// SEPARATE `adb shell pkill -2 screenrecord` call. This is deliberate: SIGINT
// (signal 2) is what makes screenrecord flush and finalize a valid MP4
// container — a dropped connection or SIGKILL leaves a corrupt/unplayable
// file.
//
// The backgrounded command's stdout/stderr MUST be redirected (verified the
// hard way): without `> /dev/null 2>&1`, the local `adb shell "... &"` call
// still blocks until the remote process exits — a bare trailing `&` inside
// an `adb shell` string does not actually detach it from the shell session,
// so the local execSync just hangs for as long as the recording runs (up to
// screenrecord's own ~180s default cap, if nothing ever stops it).
export interface ActiveRecording {
  remotePath: string;
  startedAt: number;
}

export function startScreenRecording(
  deviceSerial: string,
  opts: { width: number; height: number; bitRate?: number } = { width: 1080, height: 2424 },
): ActiveRecording {
  const remotePath = `/sdcard/hb_capture_${Date.now()}.mp4`;
  const bitRate = opts.bitRate ?? 8_000_000;
  adb(
    deviceSerial,
    `shell "screenrecord --size ${opts.width}x${opts.height} --bit-rate ${bitRate} ${remotePath} > /dev/null 2>&1 &"`,
    { timeoutMs: 5_000 },
  );
  return { remotePath, startedAt: Date.now() };
}

/** Stops a recording started with startScreenRecording, pulls it to
 *  localOutPath, and cleans up the on-device copy. */
export async function stopScreenRecording(
  deviceSerial: string, recording: ActiveRecording, localOutPath: string,
): Promise<void> {
  adb(deviceSerial, "shell pkill -2 screenrecord", { timeoutMs: 5_000 });
  // screenrecord needs a beat to flush the container header after SIGINT
  // before the file is safe to pull — pulling too early risks a truncated
  // MP4 that won't probe/play.
  await wait(800);
  fs.mkdirSync(path.dirname(localOutPath), { recursive: true });
  execSync(`"${ADB_PATH}" -s ${deviceSerial} pull ${recording.remotePath} "${localOutPath}"`, { stdio: "ignore" });
  try { adb(deviceSerial, `shell rm ${recording.remotePath}`); } catch { /* best-effort cleanup */ }
}

export function screenshot(deviceSerial: string, localOutPath: string): void {
  const remotePath = "/sdcard/hb_screenshot.png";
  adb(deviceSerial, `shell screencap -p ${remotePath}`);
  fs.mkdirSync(path.dirname(localOutPath), { recursive: true });
  execSync(`"${ADB_PATH}" -s ${deviceSerial} pull ${remotePath} "${localOutPath}"`, { stdio: "ignore" });
  try { adb(deviceSerial, `shell rm ${remotePath}`); } catch { /* best-effort cleanup */ }
}
