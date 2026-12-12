/**
 * What the simulator page tells Faceclaw's stand-ins about the world: where
 * the phone is, how the head is tilted, what the model answers. The page
 * replaces these functions with ones that read its own controls
 * (sdk/simulator/template.html); the defaults describe a phone that has
 * nothing to offer.
 */
import type { TrackedLocation } from "../../../app/native/location-types";

export type SimWorld = {
  /** Whether the wearer lets apps have the phone's position. */
  locationAllowed: () => boolean;
  /** The phone's position now, or null when it has none. */
  location: () => TrackedLocation | null;
  /** Gravity as the glasses' accelerometer reports it, in g: x forward, y to the wearer's left, z up. */
  gravity: () => { x: number; y: number; z: number };
  /** The compass heading in degrees clockwise from north. */
  heading: () => number;
  /** The model's answer to a one-file app's question. */
  askModel: (request: { prompt: string; system: string; maxTokens: number }) => Promise<string>;
  /** A line for the simulator's event list. */
  note: (text: string) => void;
};

export const simWorld: SimWorld = {
  locationAllowed: () => false,
  location: () => null,
  gravity: () => ({ x: 0, y: 0, z: 1 }),
  heading: () => 0,
  askModel: () => Promise.reject(new Error("the simulator has no model")),
  note: () => {},
};
