/**
 * A sound on the glasses with each notification that pops up: one for
 * messages, one for calls and one for the rest, so that the wearer knows
 * which it is without looking. Even notes, where the assistant's voice
 * (voice-moods.ts) slides. Settings > Notifications turns them on.
 */
import { ALL_NOTIFICATIONS, readActiveNotifications } from "../native/notification-icons";
import { notificationSoundsSetting } from "./dashboard-settings";
import { soundDesk } from "./sound-desk";
import { buildSoundSequencePayload, type Step } from "./sound-effects";

export type NotificationKind = "message" | "call" | "other";

/** By Android's Notification.CATEGORY_ values, and the numbers iPhone notifications carry (g2/ancs-client.ts). */
const KIND_BY_CATEGORY: Readonly<Record<string, NotificationKind>> = {
  msg: "message", email: "message", "4": "message", "6": "message",
  call: "call", "1": "call",
};
/** Several at once make one sound. */
const QUIET_AFTER_MS = 2000;

const REST = (ms: number): Step => ({ freq: 1, duty: 0, ms });
const RING: Step[] = [0, 1, 2].flatMap(() => [{ freq: 2093, ms: 45 }, { freq: 2637, ms: 45 }]);
export const NOTIFICATION_SOUNDS: Record<NotificationKind, Step[]> = {
  message: [{ freq: 1760, ms: 60 }, REST(40), { freq: 2349, ms: 110 }],
  call: [...RING, REST(150), ...RING],
  other: [{ freq: 1976, ms: 90 }],
};

type NotificationSource = { onNotificationShown(listener: (notificationKey: string) => void): () => void };

export function notificationKind(category: string): NotificationKind {
  return KIND_BY_CATEGORY[category] ?? "other";
}

/** Follow the shell's notifications. Called once, by each host as it starts. */
export function startNotificationSounds(source: NotificationSource): void {
  let lastAt = -Infinity;
  source.onNotificationShown((key) => {
    const now = Date.now();
    if (!notificationSoundsSetting.get() || now - lastAt < QUIET_AFTER_MS) return;
    lastAt = now;
    const category = readActiveNotifications(ALL_NOTIFICATIONS).find((one) => one.key === key)?.category ?? "";
    const payload = buildSoundSequencePayload(NOTIFICATION_SOUNDS[notificationKind(category)]);
    void Promise.resolve(soundDesk.play("notification", payload)).catch((error) => console.warn(`notification sound failed: ${error}`));
  });
}
