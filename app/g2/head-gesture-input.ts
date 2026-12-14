/**
 * Head gestures as input: runs the detector (head-gestures.ts) on the glasses'
 * accelerometer while the Head gestures setting is on and the wearer can use
 * it, and sends what it finds as the ring input it stands in for (a nod is a
 * tap, a double nod a double tap, a tilt a swipe). Both phone controllers
 * (dashboard-controller.ts, ios-preview-controller.ts) own one.
 *
 * The accelerometer stream is shared with other features that switch it on
 * and off themselves (head-angle.ts, the Accelerometer demo, EvenHub apps), so
 * a quiet stream is asked for again, and a stream that something else is
 * using is not switched off here.
 */
import { addImuListener, setImuReportEnabled, type ImuReading } from "../native/imu";
import { HeadGestureDetector, type HeadGesture } from "./head-gestures";

// Same ImuReportPace code the accelerometer demo uses (not literal Hz).
const IMU_REPORT_PACE = 200;
/** How often the wanted state, a waiting nod and the stream are checked. */
const TICK_MS = 250;
/** A stream quiet for this long is asked for again. */
const STALE_SAMPLE_MS = 3_000;
/** EventSource of a reading from the ring (imu-types.ts imuSourceLabel); it does not move with the head. */
const RING_SOURCE = 2;

/** The ring input a head gesture stands in for. */
export type HeadGestureInputKind = "click" | "double-click" | "scroll-up" | "scroll-down";

const INPUT_FOR_GESTURE: Record<HeadGesture, HeadGestureInputKind> = {
  nod: "click",
  "double-nod": "double-click",
  "tilt-left": "scroll-up",
  "tilt-right": "scroll-down",
};

export type HeadGestureInputOptions = {
  /** Whether head gestures should act now: connected, display on, unlocked, and nothing else is listening to the head. */
  wanted: () => boolean;
  /** Whether another feature is using the accelerometer stream, which then stays on when this lets go. */
  usedByOthers: () => boolean;
  /** Send the ring input a gesture stands in for. */
  inject: (kind: HeadGestureInputKind) => void;
  log: (line: string) => void;
};

export class HeadGestureInput {
  private readonly detector = new HeadGestureDetector();
  private timer: ReturnType<typeof setInterval> | null = null;
  private unsubscribe: (() => void) | null = null;
  private streaming = false;
  private lastSampleAt = 0;
  /** The temple whose readings are used, so two sensors never interleave. */
  private source: number | null = null;
  private reportedQuiet = false;

  constructor(private readonly options: HeadGestureInputOptions) {}

  /** The Head gestures setting is on or off. The timer runs only while it is on. */
  setEnabled(enabled: boolean): void {
    if (enabled === (this.timer !== null)) return;
    if (enabled) {
      this.timer = setInterval(() => this.tick(), TICK_MS);
      this.tick();
      return;
    }
    if (this.timer !== null) clearInterval(this.timer);
    this.timer = null;
    this.release();
  }

  private tick(): void {
    if (!this.options.wanted()) {
      this.release();
      return;
    }
    const now = Date.now();
    if (!this.streaming) {
      this.acquire(now);
      return;
    }
    const waiting = this.detector.settle(now);
    if (waiting) this.send(waiting);
    if (now - this.lastSampleAt > STALE_SAMPLE_MS) {
      if (!this.reportedQuiet) this.options.log("head gestures: no accelerometer samples; asking again");
      this.reportedQuiet = true;
      this.acquire(now);
    }
  }

  /** Listen to the stream and switch it on. The quiet clock starts now. */
  private acquire(nowMs: number): void {
    this.unsubscribe?.();
    this.detector.reset();
    this.source = null;
    this.unsubscribe = addImuListener((reading) => this.onReading(reading));
    setImuReportEnabled(true, IMU_REPORT_PACE);
    this.streaming = true;
    this.lastSampleAt = nowMs;
  }

  /** Stop listening; switch the stream off unless something else uses it. */
  private release(): void {
    if (!this.streaming && this.unsubscribe === null) return;
    this.unsubscribe?.();
    this.unsubscribe = null;
    this.detector.reset();
    this.reportedQuiet = false;
    if (this.streaming && !this.options.usedByOthers()) setImuReportEnabled(false, IMU_REPORT_PACE);
    this.streaming = false;
  }

  private onReading(reading: ImuReading): void {
    if (!this.streaming || reading.source === RING_SOURCE) return;
    if (this.source === null) this.source = reading.source;
    else if (reading.source !== this.source) return;
    const now = Date.now();
    this.lastSampleAt = now;
    this.reportedQuiet = false;
    const gesture = this.detector.sample(reading, now);
    if (gesture) this.send(gesture);
  }

  private send(gesture: HeadGesture): void {
    this.options.log(`head gesture: ${gesture}`);
    this.options.inject(INPUT_FOR_GESTURE[gesture]);
  }
}
