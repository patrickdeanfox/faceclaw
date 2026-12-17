/**
 * Browser twin of app/native/calendar.ts for the simulator: the events are
 * the ones written in the page's Phone data tab (world.ts), read at once
 * with nothing cached. Keep the exports in step with the phone file.
 */
import type { CalendarEvent, CalendarReadState } from "../../../../app/native/calendar-types";
import { hasCalendarPermission } from "../../../../app/native/calendar-permissions";
import { simPhoneDataChanged, simWorld } from "../world";

export type { CalendarEvent } from "../../../../app/native/calendar-types";

// Keep in sync with the same defaults in the phone file.
const DEFAULT_MAX_EVENTS = 50;
const DEFAULT_WINDOW_MS = 14 * 24 * 60 * 60 * 1000;

const listeners = new Set<() => void>();
simPhoneDataChanged.calendar = () => { for (const listener of Array.from(listeners)) listener(); };

export function onCalendarChanged(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function getCalendarReadState(): CalendarReadState { return "ready"; }

export function readUpcomingEvents(maxEvents = DEFAULT_MAX_EVENTS, windowMs = DEFAULT_WINDOW_MS, _forceRefresh = false): CalendarEvent[] {
  if (!hasCalendarPermission()) return [];
  const nowMs = Date.now();
  return simWorld.calendarEvents()
    .filter((event) => event.endMs > nowMs && event.startMs < nowMs + windowMs)
    .sort((a, b) => a.startMs - b.startMs)
    .slice(0, maxEvents);
}

export async function readUpcomingEventsAsync(maxEvents = DEFAULT_MAX_EVENTS, windowMs = DEFAULT_WINDOW_MS): Promise<CalendarEvent[]> {
  return readUpcomingEvents(maxEvents, windowMs);
}

/** Nothing is cached here. */
export function invalidateCalendarCache(): void {}
