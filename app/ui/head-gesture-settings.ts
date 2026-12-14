/**
 * Settings > Gestures: whether the head drives the screen. A nod is a tap, two
 * nods a double tap, a tilt of the head to a shoulder a swipe. The phone
 * controllers read this to run head-gesture-input.ts; Halo's hint lines read
 * it to say "Tap or nod".
 */
import { ConfigSettingBoolean } from "./dashboard-settings";

// The storage key and default are also read by ui/halo/halo.ts (HEAD_GESTURES_KEY); keep them in sync.
export const headGesturesSetting = new ConfigSettingBoolean({
  id: "head-gestures",
  label: "Head gestures",
  storageKey: "gestures.headGestures",
  defaultValue: false,
  // Three lines at most show (the Settings panel's description band).
  description: "Nod to tap, nod twice for a double tap, tilt your head to a shoulder to swipe. Uses the glasses' motion sensor, so it costs battery.",
});
