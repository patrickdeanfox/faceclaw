/**
 * The phone's own data for one-file apps (sdk/host.ts SdkPhoneData): the
 * weather, the calendar, the phone's notifications and its music player.
 * Each is read through the code Faceclaw's built-in apps use, so an app sees
 * what the Weather, Calendar, Notifications and Music apps show, on either
 * phone, and nothing is fetched or stored a second time.
 */
import { ensureCalendarPermission } from "../../../native/calendar-permissions";
import { readUpcomingEventsAsync } from "../../../native/calendar";
import { mediaControllerBridge } from "../../../native/media-controller";
import { readActiveNotifications } from "../../../native/notification-icons";
import { shouldShowNotificationOnGlasses } from "../../../native/notification-sources";
import { weatherBridge } from "../../../native/weather";
import type { SdkPhoneData } from "./host";

/** Weather older than this is fetched again before an app gets it; the Weather app's own refresh period (native/weather.ts APP_REFRESH_MS). */
const WEATHER_MAX_AGE_MS = 30 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

export const sdkPhoneData: SdkPhoneData = {
  async weather() {
    let state = weatherBridge.snapshot();
    if (state.current === null || state.lastUpdatedMs === null || Date.now() - state.lastUpdatedMs > WEATHER_MAX_AGE_MS) {
      await weatherBridge.refreshNow();
      state = weatherBridge.snapshot();
    }
    const current = state.current;
    if (current === null) throw new Error(`weather: ${state.status}`);
    return {
      place: state.locationName, temperatureF: current.temperatureF, description: current.description, condition: current.condition,
      humidityPercent: current.humidityPercent, windSpeedMph: current.windSpeedMph, windDirection: current.windDirection,
      daytime: current.isDaytime, updatedMs: state.lastUpdatedMs,
      forecast: state.forecast.map((period) => ({
        name: period.name, startMs: period.startTimeMs, temperatureF: period.temperatureF, description: period.shortForecast,
        condition: period.condition, precipitationPercent: period.precipitationPercent, daytime: period.isDaytime,
      })),
    };
  },

  async calendar(maxEvents, days) {
    if (!(await ensureCalendarPermission())) throw new Error("calendar: the phone has not allowed Faceclaw to read the calendar");
    const events = await readUpcomingEventsAsync(maxEvents, days * DAY_MS);
    return events.map((event) => ({
      title: event.title, startMs: event.startMs, endMs: event.endMs, allDay: event.allDay, location: event.location, calendar: event.calendarName,
    }));
  },

  async notifications(max) {
    // Sources the wearer keeps off the glasses stay off them here too.
    return readActiveNotifications()
      .filter((notification) => shouldShowNotificationOnGlasses(notification.packageName))
      .slice(0, max)
      .map((notification) => ({
        app: notification.appName, title: notification.title, text: notification.bigText || notification.text, postedMs: notification.postTime,
      }));
  },

  async media() {
    if (!mediaControllerBridge.hasAccess()) throw new Error(`media: ${mediaControllerBridge.accessLabel}`);
    await mediaControllerBridge.refresh?.();
    const state = mediaControllerBridge.snapshot();
    return {
      available: state.available, app: state.appName, state: state.playbackState, title: state.title, artist: state.artist, album: state.album,
      positionMs: state.positionMs, durationMs: state.durationMs,
    };
  },

  async mediaCommand(command) {
    if (!mediaControllerBridge.hasAccess()) throw new Error(`media: ${mediaControllerBridge.accessLabel}`);
    if (command === "playPause") await mediaControllerBridge.playPause();
    else if (command === "next") await mediaControllerBridge.skipNext();
    else await mediaControllerBridge.skipPrevious();
  },
};
