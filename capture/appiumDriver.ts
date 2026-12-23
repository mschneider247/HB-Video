// Appium/UiAutomator2-based element resolution and tapping — replaces the
// `adb shell uiautomator dump` approach retired in adbDriver.ts. See that
// file's header comment on the UI-tree-resolution section for the two real
// problems that drove this migration (a regex bug, and a genuine "screens
// with continuous ambient animation never report idle" limitation that the
// raw CLI has no way around).
//
// App launch, force-stop, and screen recording all stay on plain adb
// (adbDriver.ts) — this module only replaces resolveTestId/tapTestId.
//
// Requires an Appium server running with the uiautomator2 driver installed:
//   npx appium driver install uiautomator2
//   npx appium server -p 4723
import { remote, Browser } from "webdriverio";

const PACKAGE_NAME = "com.socialsin.habitbeast";
const MAIN_ACTIVITY = ".MainActivity";

export interface AppiumSession {
  driver: Browser;
}

export interface AppiumSessionOptions {
  hostname?: string;
  port?: number;
  /** appium:waitForIdleTimeout — the whole reason for this migration. At 0
   *  ("don't wait for idle at all") the on-device UiAutomator2 instrumentation
   *  process crashed intermittently and unpredictably ("socket hang up" /
   *  "instrumentation process is not running") across many capture attempts,
   *  not tied to any particular screen or element. A small non-zero value is
   *  worth testing as a fix — 0 may be hammering the instrumentation server
   *  harder than it can reliably handle, rather than being purely beneficial.
   *  250ms is still far below the multi-second stalls that made the raw
   *  `uiautomator dump` CLI unusable on ambient-animation screens. */
  waitForIdleTimeout?: number;
}

export async function startAppiumSession(
  deviceSerial: string, opts: AppiumSessionOptions = {},
): Promise<AppiumSession> {
  const driver = await remote({
    hostname: opts.hostname ?? "127.0.0.1",
    port: opts.port ?? 4723,
    logLevel: "warn",
    capabilities: {
      platformName: "Android",
      "appium:automationName": "UiAutomator2",
      "appium:udid": deviceSerial,
      "appium:appPackage": PACKAGE_NAME,
      "appium:appActivity": MAIN_ACTIVITY,
      // App launch/relaunch is owned by adbDriver.ts's launchApp/
      // forceStopApp, called before a scene ever starts an Appium session —
      // autoLaunch:false stops Appium from redundantly (re)launching or
      // resetting the app itself when the session opens.
      "appium:autoLaunch": false,
      "appium:noReset": true,
      "appium:waitForIdleTimeout": opts.waitForIdleTimeout ?? 250,
    },
  });
  return { driver };
}

export async function stopAppiumSession(session: AppiumSession): Promise<void> {
  await session.driver.deleteSession();
}

/** Retries a whole capture call end to end (not just one element lookup).
 *  The on-device UiAutomator2 instrumentation process crashes intermittently
 *  mid-session ("socket hang up" / "instrumentation process is not
 *  running") — observed across a fresh emulator boot AND a freshly
 *  restarted Appium server, so it isn't stale state on either side; it
 *  looks like an inherent flakiness of this driver/emulator/API-level
 *  combination under load rather than something a longer wait or a smarter
 *  selector fixes. Every scene's top-level capture function is already
 *  self-contained (force-stops and relaunches the app itself), so simply
 *  retrying the whole thing with a brand new Appium session is a
 *  legitimate, low-cost way to route around it. */
export async function withRetries<T>(fn: () => Promise<T>, attempts = 4): Promise<T> {
  let lastErr: unknown;
  for (let i = 1; i <= attempts; i++) {
    try {
      return await fn();
    } catch (err) {
      lastErr = err;
      console.warn(`⚠️  attempt ${i}/${attempts} failed: ${err instanceof Error ? err.message : err}`);
      if (i < attempts) await new Promise(resolve => setTimeout(resolve, 2000));
    }
  }
  throw lastErr instanceof Error ? lastErr : new Error(String(lastErr));
}

// RN's testID is exposed on Android as a bare resource-id string with no
// app-package prefix (unlike normal Android R.id values) — confirmed against
// a real `uiautomator dump` before this module existed. The `-android
// uiautomator` selector strategy matches that literal string exactly.
function testIdSelector(testId: string): string {
  return `android=new UiSelector().resourceId("${testId}")`;
}

/** Resolves a testID's on-screen center point, or null if it doesn't appear
 *  within timeoutMs. Mainly useful for debugging/logging — scene scripts
 *  should generally prefer tapTestId, which resolves and taps in one call. */
export async function resolveTestId(
  session: AppiumSession, testId: string, timeoutMs = 8000,
): Promise<{ x: number; y: number } | null> {
  const el = session.driver.$(testIdSelector(testId));
  try {
    await el.waitForExist({ timeout: timeoutMs });
  } catch {
    return null;
  }
  const location = await el.getLocation();
  const size = await el.getSize();
  return {
    x: Math.round(location.x + size.width / 2),
    y: Math.round(location.y + size.height / 2),
  };
}

/** Raw coordinate tap via Appium's own W3C pointer action, rather than a
 *  separate `adb shell input tap`. Mixing raw adb-injected input with an
 *  active UiAutomator2 instrumentation session appears to drop touches —
 *  three consecutive scene runs' Home-screen tap (adb-based) silently
 *  missed while an Appium session was live, despite the same coordinate
 *  working reliably in every pre-Appium test earlier this project. Routing
 *  every tap through Appium once a session is open avoids that. */
export async function tap(session: AppiumSession, x: number, y: number): Promise<void> {
  await session.driver.action("pointer", { parameters: { pointerType: "touch" } })
    .move({ x: Math.round(x), y: Math.round(y) })
    .down()
    .pause(50)
    .up()
    .perform();
}

// Dev-build-only warning toasts (the "Open debugger to view warnings"
// LogBox banner, RevenueCat's billing-unavailable-on-emulator error) sit at
// a fixed position near the bottom of the screen and don't auto-dismiss —
// confirmed via a real dump that one overlapped a real button's bounds
// almost exactly ([63,2031][1017,2172] vs the toast's [26,2030][1054,2155])
// and silently absorbed a tap meant for the button beneath it.
//
// Tapping the toast body does NOT work — tried first, and it backfired:
// React Native's LogBox banner treats a tap anywhere on the body as "expand
// to full error view," not "dismiss," which opened a blocking full-screen
// overlay instead of clearing anything. Two gesture-chain approaches
// (vertical scroll of the modal, horizontal swipe of the toast) were tried
// next and neither moved anything on screen — a separate bug in how the
// W3C action chains here get built/executed, not evidence those were the
// wrong gestures.
//
// The actual fix: the toast has its own small circular close (X) button at
// its right edge, distinct from the rest of the tappable body — tapping
// that specific point dismisses it without expanding anything. This uses
// the plain single-point `tap()` above (already proven reliable for every
// other tap in this module) instead of a multi-point action chain, so it
// isn't exposed to the chain bug at all.
export async function dismissToast(session: AppiumSession, descriptionContains: string): Promise<void> {
  const toast = session.driver.$(`android=new UiSelector().descriptionContains("${descriptionContains}")`);
  if (!(await toast.isExisting())) return;

  // Prefer a dedicated close-icon element if UiAutomator2 exposes one.
  const closeIcon = session.driver.$(
    `android=new UiSelector().descriptionMatches("(?i).*close.*")`,
  );
  if (await closeIcon.isExisting()) {
    const location = await closeIcon.getLocation();
    const size = await closeIcon.getSize();
    await tap(session, location.x + size.width / 2, location.y + size.height / 2);
    return;
  }

  // Fall back to the close button's approximate position: a small circle
  // inset from the toast's right edge, vertically centered on the toast.
  const location = await toast.getLocation();
  const size = await toast.getSize();
  await tap(session, location.x + size.width - 28, location.y + size.height / 2);
}

/** Taps whatever's under the given exact visible text — for screens (Home,
 *  namely) where a testID exists on the target but its value depends on
 *  data this project doesn't have a manifest of (a habit's id), so there's
 *  nothing fixed to search for except the label text itself. This sidesteps
 *  the hand-measured-coordinate problem those screens otherwise need:
 *  Appium doesn't require "idle" the way the retired `uiautomator dump` CLI
 *  did, so — unlike that approach — resolving Home elements live is not
 *  the thing that was actually broken; the fixed coordinate was. */
export async function tapText(session: AppiumSession, text: string, timeoutMs = 15000): Promise<void> {
  const el = session.driver.$(`android=new UiSelector().textContains("${text}")`);
  await el.waitForExist({ timeout: timeoutMs });
  await el.click();
}

export async function tapTestId(session: AppiumSession, testId: string, timeoutMs = 15000): Promise<void> {
  // waitForClickable is web/desktop-only in this wdio version — not
  // available for native mobile automation — so this just waits for
  // existence and clicks; UiAutomator2 itself will error the click if the
  // element genuinely isn't tappable yet.
  const el = session.driver.$(testIdSelector(testId));
  await el.waitForExist({ timeout: timeoutMs });
  await el.click();
}
