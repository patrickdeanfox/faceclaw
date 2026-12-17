/**
 * Shared assistant types. Kept backend-agnostic so the UI (AssistantLayer)
 * talks to the same session surface whether the turn runs on the phone
 * (direct provider loop) or against the user's own agent (external bridge,
 * later phases).
 */

/** Situational grounding injected per turn (system prompt in direct mode). */
export type AssistantContext = {
  /** Foreground app id, or null when the sidebar/launcher is all that's up. */
  foregroundApp: string | null;
  foregroundTitle: string | null;
  screenOn: boolean;
  /** Human-readable local time, e.g. "Thu Jul 24, 3:15 PM". */
  localTime: string;
  /** Headset battery percent (0..100), or null if unknown. */
  headsetBattery: number | null;
};

/** How a turn ended. An external agent may add what makes it a dialogue. */
export type AssistantTurnResult = {
  stopReason: string | null;
  /** Answers the wearer can pick, the best one first. */
  choices?: readonly string[];
  /** Who the wearer talks with when it is not the assistant itself, such as a coding session. */
  title?: string;
};

export type AssistantTurnCallbacks = {
  /** Streamed reply text (delta plus the full text so far). */
  onTextDelta: (delta: string, textSoFar: string) => void;
  /** A tool is being invoked; label is display-ready, e.g. "calendar.list_events". */
  onToolActivity: (label: string) => void;
  onTurnDone: (result: AssistantTurnResult) => void;
  onError: (message: string) => void;
};

/** A handle to an in-flight turn. */
export type AssistantTurnHandle = {
  cancel(): void;
};

/** Connection settings for the external agent bridge (assistant.bridge* settings). */
export type AssistantBridgeConfig = {
  host: string;
  port: number;
  token: string;
};
