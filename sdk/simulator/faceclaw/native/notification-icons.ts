/**
 * Browser twin of app/native/notification-icons.ts for the simulator: the
 * phone's notifications are the ones written in the page's Phone data tab
 * (world.ts). Shaped like the iPhone file (notification-icons.ios.ts): an
 * app's icon is the bundled Pebble icon for its name, and there are no
 * pictures, avatars or custom layouts. Keep the exports in step with the
 * phone file.
 */
import type { GrayImage } from "../../../../app/graphics/image";
import { pebbleIcon } from "../../../../app/graphics/pebble-icons";
import { notificationAppIcon, notificationCategoryIcon } from "../../../../app/native/notification-app-icons";
import { rememberNotificationSources } from "../../../../app/native/notification-sources";
import type { AndroidNotification } from "../../../../app/native/notification-types";
import { simPhoneDataChanged, simWorld } from "../world";

export type { AndroidNotification, AndroidNotificationAction } from "../../../../app/native/notification-types";

export type NotificationIconsResult = { icons: GrayImage[]; keys: string[]; stale: boolean };
export type NotificationIconResult = { icon: GrayImage | null; stale: boolean };
export type NotificationImageResult = { image: GrayImage | null; stale: boolean };

/** Keep in sync with ALL_NOTIFICATIONS in the phone file. */
export const ALL_NOTIFICATIONS = 0x7fffffff;
const DEFAULT_MAX_NOTIFICATIONS = 50;

const NO_IMAGE: NotificationImageResult = { image: null, stale: false };

const postedListeners = new Set<(key: string) => void>();
const removedListeners = new Set<(key: string) => void>();
const changedListeners = new Set<() => void>();

simPhoneDataChanged.notifications = (postedKey) => {
  rememberNotificationSources(simWorld.notifications());
  if (postedKey) for (const listener of Array.from(postedListeners)) listener(postedKey);
  for (const listener of Array.from(changedListeners)) listener();
  if (postedKey) simWorld.popUpNotification(postedKey);
};

function subscribe<T>(listeners: Set<T>, listener: T): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function notificationIcon(notification: AndroidNotification): GrayImage {
  const name = notificationAppIcon(notification.packageName, notification.appName) ?? notificationCategoryIcon(notification.category);
  return pebbleIcon(name).clone();
}

export function readActiveNotifications(maxNotifications = DEFAULT_MAX_NOTIFICATIONS): AndroidNotification[] {
  return simWorld.notifications().slice(0, Math.max(0, maxNotifications));
}

export function readActiveNotificationIcons(maxIcons: number, _allowStale: boolean): NotificationIconsResult {
  // One icon per source, standing for its first notification.
  const sources = new Map<string, AndroidNotification>();
  for (const notification of readActiveNotifications(ALL_NOTIFICATIONS)) {
    if (!sources.has(notification.packageName)) sources.set(notification.packageName, notification);
  }
  const shown = Array.from(sources.values()).slice(0, Math.max(0, maxIcons));
  return { icons: shown.map(notificationIcon), keys: shown.map((notification) => notification.key), stale: false };
}

export function readNotificationIconByKey(key: string, _allowStale: boolean): NotificationIconResult {
  const notification = readActiveNotifications(ALL_NOTIFICATIONS).find((candidate) => candidate.key === key);
  return { icon: notification ? notificationIcon(notification) : null, stale: false };
}

export function readNotificationPicture(_notification: AndroidNotification, _maxWidth: number, _maxHeight: number, _allowStale: boolean): NotificationImageResult {
  return NO_IMAGE;
}

export function readNotificationLargeIcon(_notification: AndroidNotification, _size: number, _allowStale: boolean): NotificationImageResult {
  return NO_IMAGE;
}

export function readNotificationCustomView(_notification: AndroidNotification, _maxWidth: number, _maxHeight: number, _allowStale: boolean): NotificationImageResult {
  return NO_IMAGE;
}

/** The tab's notifications have no actions of their own. */
export function invokeNotificationAction(_notificationKey: string, _actionIndex: number): boolean {
  return false;
}

export function dismissNotification(notificationKey: string): boolean {
  if (!simWorld.notifications().some((notification) => notification.key === notificationKey)) return false;
  simWorld.dismissNotification(notificationKey);
  for (const listener of Array.from(removedListeners)) listener(notificationKey);
  for (const listener of Array.from(changedListeners)) listener();
  return true;
}

export function onAndroidNotificationPosted(listener: (notificationKey: string) => void): () => void {
  return subscribe(postedListeners, listener);
}

export function onAndroidNotificationRemoved(listener: (notificationKey: string) => void): () => void {
  return subscribe(removedListeners, listener);
}

export function onAndroidNotificationsChanged(listener: () => void): () => void {
  return subscribe(changedListeners, listener);
}
