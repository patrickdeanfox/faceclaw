/**
 * Browser twin of app/native/weather.ts for the simulator. The phone finds
 * its position, asks a weather service and parses the answer; here the
 * weather is what the page's Phone data tab says (world.ts), given at once,
 * and there is no schedule: the tab says when it changed. Keep the exports
 * in step with the phone file.
 */
import type * as Phone from "../../../../app/native/weather";
import { hasLocationPermission } from "../../../../app/native/location-permissions";
import { simPhoneDataChanged, simWorld } from "../world";

export type WeatherPhase = Phone.WeatherPhase;
export type WeatherSource = Phone.WeatherSource;
export type WeatherCondition = Phone.WeatherCondition;
export type CurrentWeather = Phone.CurrentWeather;
export type ForecastPeriod = Phone.ForecastPeriod;
export type WeatherState = Phone.WeatherState;

/** Keep in sync with WEATHER_SOURCE_NAMES in the phone file. */
export const WEATHER_SOURCE_NAMES: Record<WeatherSource, string> = {
  nws: "NWS",
  "open-meteo": "Open-Meteo",
};

/** The source the tab's weather is credited to. */
const SIM_SOURCE: WeatherSource = "open-meteo";
/** How far apart the forecast's periods start: the phone's services give a day and a night each day. */
const PERIOD_MS = 12 * 60 * 60 * 1000;

// Keep in sync with the same messages in the phone file (DEFAULT_STATE, refresh, the fetch failure text).
const STATUS = {
  noPermission: "Location permission is required for local weather.",
  updated: "Weather updated.",
  unreachable: "Couldn't reach the weather service. Check the phone's connection and retry.",
} as const;

const EMPTY = { source: null, locationName: "", current: null, forecast: [], lastUpdatedMs: null };

function stateNow(): WeatherState {
  if (!hasLocationPermission()) return { ...EMPTY, phase: "permission-required", status: STATUS.noPermission };
  const weather = simWorld.weather();
  if (!weather) return { ...EMPTY, phase: "error", status: STATUS.unreachable };
  const nowMs = Date.now();
  return {
    phase: "ready",
    status: STATUS.updated,
    source: SIM_SOURCE,
    locationName: weather.place,
    current: {
      temperatureF: weather.temperatureF, description: weather.description, humidityPercent: weather.humidityPercent,
      windSpeedMph: weather.windSpeedMph, windDirection: weather.windDirection, timestampMs: nowMs, observed: true,
      condition: weather.condition, isDaytime: weather.daytime,
    },
    forecast: weather.forecast.map((period, index) => ({
      name: period.name, startTimeMs: nowMs + index * PERIOD_MS, temperatureF: period.temperatureF,
      shortForecast: period.description, detailedForecast: period.description, precipitationPercent: null,
      windSpeed: `${weather.windSpeedMph} mph`, windDirection: weather.windDirection, isDaytime: period.daytime, condition: period.condition,
    })),
    lastUpdatedMs: nowMs,
  };
}

export class WeatherBridge {
  private readonly listeners = new Set<(state: WeatherState) => void>();

  constructor() {
    simPhoneDataChanged.weather = () => this.emit();
  }

  onStateChange(listener: (state: WeatherState) => void): () => void {
    this.listeners.add(listener);
    listener(this.snapshot());
    return () => this.listeners.delete(listener);
  }

  snapshot(): WeatherState {
    return stateNow();
  }

  start(): void { this.emit(); }
  stop(): void {}
  setSessionActive(_active: boolean): void {}
  setBackgroundRefresh(_enabled: boolean): void {}
  async refreshNow(): Promise<void> { this.emit(); }

  private emit(): void {
    const state = this.snapshot();
    for (const listener of Array.from(this.listeners)) listener(state);
  }
}

export const weatherBridge = new WeatherBridge();
