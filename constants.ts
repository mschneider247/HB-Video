// The monster roster is no longer kept here: the rig videos read the app's own
// MONSTERS and live rigs (rig/outfits.ts rigRoster), so new species such as
// Bonder show up without edits. The old 9-monster sprite roster lives on in
// archive/legacy/ with the pipeline that used it.

// Falls back into the CTA slot whenever a generation request leaves it blank,
// so every video ends on a call to action by default without the wizard
// having to remember to type one each time.
export const DEFAULT_CTA = "habitbeast.com";

/** The end card's top line, over the CTA (Dec 26 2026: the URL already says Habit Beast). */
export const END_CARD_HOOK = "TRAIN YOUR BEAST";

/** The end card's bottom line. "To play", not just "free": Monster Trainer Pro (the
 *  app's subscription) lifts the free cap of LV 9 / 6 habits, and the videos show LV 62.
 *  No ads is plain true: the app has no ad SDK. */
export const END_CARD_TAG = "FREE TO PLAY · NO ADS";

/** Where to get it, for when the closing line doesn't already say iOS and Android. */
export const END_CARD_STORES = "iOS + ANDROID";
