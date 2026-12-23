// First working capture scene (build-order step 1/2 of the app-capture plan):
// Home -> tap a chip habit -> quick-complete modal -> tap a chip (logs, 6.0+).
//
// The Home-screen chip tap resolves by its visible label text (tapText),
// not a hand-measured coordinate. A hardcoded pixel position was the first
// approach and it was genuinely unreliable in practice — repeated runs
// mis-tapped a different Home element (once landing on an unrelated locked
// category icon) even with the exact same on-screen layout, and switching
// the tap mechanism (raw adb vs Appium's own pointer action) didn't fix it,
// which pointed at the coordinate itself rather than the input method.
// Resolving by text sidesteps that: it doesn't matter that Home lacks a
// stable testID for a specific habit (there's no manifest of the account's
// habit ids to look one up by), because Appium doesn't need the screen to
// report "idle" to search it — unlike the retired `uiautomator dump` CLI,
// which was the actual reason Home couldn't be resolved live before.
import * as path from "path";
import {
  pickDevice, launchApp, forceStopApp, wait,
  startScreenRecording, stopScreenRecording,
} from "../adbDriver";
import { startAppiumSession, stopAppiumSession, tapText, tapTestId, dismissToast, withRetries } from "../appiumDriver";
import { RECORDINGS_DIR } from "../../config";

// Whichever plain duration/chip habit is on the account and NOT already
// completed today — a habit already checked off changes what's on screen
// (confirmed: re-running against an already-done "Walk" habit stopped
// resolving as expected). Swap this per account/seed data and re-runs.
const HOME_HABIT_LABEL = "No Mucking About";

export interface QuickCompleteChipsResult {
  outputPath: string;
}

export async function captureQuickCompleteChips(): Promise<QuickCompleteChipsResult> {
  const device = pickDevice();

  forceStopApp(device);
  await wait(1000);
  launchApp(device);
  await wait(4000); // cold start + bundle load

  const appium = await startAppiumSession(device);
  try {
    // Dev-build-only warning toasts (LogBox "Open debugger", RevenueCat's
    // billing-unavailable-on-emulator error) appear right at cold launch
    // and sit at a fixed screen position near the bottom — confirmed via a
    // real dump that one overlapped the LOG button's bounds almost exactly
    // and silently absorbed the tap meant for it. Clear them here, before
    // recording even starts, so they never appear in the footage at all —
    // clearing them later (right before the LOG tap, the first version of
    // this fix) still let them show up on Home for the first second or two
    // of every capture. Tapping the toast body backfires (expands to a
    // blocking full-screen error view instead of dismissing), so this taps
    // each toast's own close (X) button instead.
    await dismissToast(appium, "Open debugger");
    await wait(300);
    await dismissToast(appium, "RevenueCat");
    await wait(300);

    const recording = startScreenRecording(device, { width: 1080, height: 2424 });
    await wait(500); // let the recording actually start before the first tap

    await tapText(appium, HOME_HABIT_LABEL);
    await wait(1000); // modal entrance transition

    // A fresh RevenueCat/LogBox toast can still appear mid-flow (e.g. a
    // retried purchases check) — clear again right before the tap that
    // matters most.
    await dismissToast(appium, "Open debugger");
    await dismissToast(appium, "RevenueCat");
    await wait(300);

    // Since app 6.0 (habitBeast 346c2c1, "Quick LOG paths") a quick-value chip
    // tap logs in one go — there's no separate LOG tap after it any more. The
    // old chip → quick-complete-log-button sequence would now try to tap LOG
    // on a sheet that has already logged and closed. Untested on the emulator
    // since the change (the UiAutomator2 flakiness blocker is still open).
    await tapTestId(appium, "quick-chip-1"); // GOAL chip → logs
    await wait(4000); // hold on the completion feedback (checkmark/XP/etc.)

    const outputPath = path.join(RECORDINGS_DIR, `quickComplete_chips_${Date.now()}.mp4`);
    await stopScreenRecording(device, recording, outputPath);

    return { outputPath };
  } finally {
    await stopAppiumSession(appium);
  }
}

if (require.main === module) {
  withRetries(captureQuickCompleteChips, 3)
    .then(r => console.log("✅ saved:", r.outputPath))
    .catch(err => { console.error("❌", err); process.exit(1); });
}
