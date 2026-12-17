/**
 * Draws the companion: a round little creature with two eyes and a light on
 * an antenna, from a pose (poses.ts). Everything is worked out from its
 * size, so it can be drawn small beside a text or large on its own.
 */
import { GrayImage } from "../../graphics/image";
import type { Pose } from "./poses";

/** Gray levels: the outline and face, the body inside it, and what floats beside it. */
const BRIGHT = 255;
const BODY = 40;
const EXTRA = 170;
/** Black that covers what is behind it: 0 would let that show through on the shell's surface. */
const INK = 1;

/** Samples along each side of a pixel, for smooth edges. */
const SAMPLES = 3;
/** The body without its antenna and jumps, as parts of the picture's size. */
const BODY_WIDTH = 0.66;
const BODY_HEIGHT = 0.52;
const GROUND = 0.94;
const OUTLINE = 0.035;
const ANTENNA = 0.13;
/** Where the body is widest, as a part of its height from the ground, and how much narrower it is on the ground. */
const BELLY = 0.36;
const FOOT = 0.14;
/** How far up its rounded feet go, and how much they take off its width. */
const HEEL = 0.13;
const HEEL_ROUND = 0.16;
const EYE_HEIGHT = 0.5;
const EYE_APART = 0.145;
const MOUTH_HEIGHT = 0.26;
const FULL_STRETCH = 0.5;

type Painter = {
  size: number;
  /** Paint where `inside` holds, by how much of each pixel it covers. */
  fill: (left: number, top: number, right: number, bottom: number, value: number, inside: (x: number, y: number) => boolean) => void;
};

function painter(image: GrayImage, originX: number, originY: number, size: number): Painter {
  return {
    size,
    fill(left, top, right, bottom, value, inside) {
      for (let y = Math.max(0, Math.floor(top)); y < Math.min(size, Math.ceil(bottom)); y++) {
        for (let x = Math.max(0, Math.floor(left)); x < Math.min(size, Math.ceil(right)); x++) {
          let hits = 0;
          for (let row = 0; row < SAMPLES; row++) {
            for (let column = 0; column < SAMPLES; column++) if (inside(x + (column + 0.5) / SAMPLES, y + (row + 0.5) / SAMPLES)) hits++;
          }
          if (hits === 0) continue;
          const part = hits / (SAMPLES * SAMPLES);
          const under = image.getPixel(originX + x, originY + y);
          image.setPixel(originX + x, originY + y, Math.max(INK, Math.round(under + (value - under) * part)));
        }
      }
    },
  };
}

function ellipse(on: Painter, x: number, y: number, rx: number, ry: number, value: number): void {
  on.fill(x - rx, y - ry, x + rx, y + ry, value, (px, py) => ((px - x) / rx) ** 2 + ((py - y) / ry) ** 2 <= 1);
}

/** A round-ended line through points. */
function stroke(on: Painter, points: readonly (readonly [number, number])[], thick: number, value: number): void {
  const half = thick / 2;
  const xs = points.map((point) => point[0]), ys = points.map((point) => point[1]);
  on.fill(Math.min(...xs) - half, Math.min(...ys) - half, Math.max(...xs) + half, Math.max(...ys) + half, value, (px, py) => {
    for (let i = 1; i < points.length; i++) {
      const [ax, ay] = points[i - 1]!, [bx, by] = points[i]!;
      const dx = bx - ax, dy = by - ay;
      const along = Math.min(1, Math.max(0, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy || 1)));
      if ((px - ax - along * dx) ** 2 + (py - ay - along * dy) ** 2 <= half * half) return true;
    }
    return false;
  });
}

function arc(x: number, y: number, halfWidth: number, bend: number): [number, number][] {
  return [-1, -0.66, -0.33, 0, 0.33, 0.66, 1].map((at) => [x + at * halfWidth, y + bend * (1 - at * at)]);
}

/** Half the body's width at a height (0 on the ground, 1 at the top), as a part of its widest. */
function widthAt(height: number): number {
  if (height < BELLY) {
    const heel = height < HEEL ? HEEL_ROUND * (1 - Math.sqrt(1 - ((HEEL - height) / HEEL) ** 2)) : 0;
    return 1 - FOOT * ((BELLY - height) / BELLY) ** 2 - heel;
  }
  return Math.sqrt(Math.max(0, 1 - ((height - BELLY) / (1 - BELLY)) ** 2));
}

/** Draw it into the `size` by `size` square at (x, y). */
export function drawCompanion(image: GrayImage, x: number, y: number, size: number, pose: Pose): void {
  const on = painter(image, x, y, size);
  const line = Math.max(1.5, size * OUTLINE);
  const height = size * BODY_HEIGHT * pose.tall;
  const half = (size * BODY_WIDTH * pose.wide) / 2;
  const ground = size * GROUND - pose.jump * size * BODY_HEIGHT;
  /** The middle of the body at a height: it leans from the ground up. */
  const middle = (at: number) => size / 2 + pose.lean * half * 2 * at * at;
  const top = ground - height;

  const inBody = (inset: number) => (px: number, py: number) => {
    const at = (ground - inset - py) / (height - 2 * inset);
    return at >= 0 && at <= 1 && Math.abs(px - middle((ground - py) / height)) <= widthAt(at) * (half - inset);
  };

  // The antenna goes behind the body, its light in front of everything.
  const tipX = middle(1) + pose.lean * size * 0.2, tipY = top - size * ANTENNA;
  stroke(on, [[middle(0.95), top + line], [tipX, tipY]], line * 0.8, BRIGHT);
  const reach = half * 2 + size * 0.1;
  on.fill(size / 2 - reach, top, size / 2 + reach, ground, BRIGHT, inBody(0));
  on.fill(size / 2 - reach, top, size / 2 + reach, ground, BODY, inBody(line));
  const lamp = size * 0.045;
  ellipse(on, tipX, tipY, lamp + line * 0.4, lamp + line * 0.4, BRIGHT);
  if (pose.light < 1) ellipse(on, tipX, tipY, lamp * 0.8, lamp * 0.8, Math.round(INK + pose.light * BRIGHT * FULL_STRETCH));

  drawFace(on, pose, middle, ground, height, line);
  drawExtra(on, pose, size / 2 + half, top);
}

function drawFace(on: Painter, pose: Pose, middle: (at: number) => number, ground: number, height: number, line: number): void {
  const { size } = on;
  const eyeY = ground - height * EYE_HEIGHT, apart = size * EYE_APART * Math.sqrt(pose.wide);
  const shiftX = pose.look[0] * size * 0.035, shiftY = pose.look[1] * size * 0.03;
  for (const side of [-1, 1]) {
    const x = middle(EYE_HEIGHT) + side * apart + shiftX, y = eyeY + shiftY;
    const rx = size * 0.045, ry = size * 0.075;
    switch (pose.eyes) {
      case "open":
      case "sad":
        ellipse(on, x, y, rx, Math.max(line / 2, ry * (1 - pose.blink)), BRIGHT);
        if (pose.eyes === "sad") stroke(on, [[x + side * rx * 1.5, y - ry * 1.15], [x - side * rx, y - ry * 1.75]], line * 0.8, BRIGHT);
        break;
      case "wide":
        ellipse(on, x, y, rx * 1.3, ry * 1.2, BRIGHT);
        break;
      case "closed":
        stroke(on, arc(x, y, rx * 1.5, ry * 0.6), line, BRIGHT);
        break;
      case "happy":
        stroke(on, arc(x, y + ry * 0.4, rx * 1.5, -ry * 1.1), line, BRIGHT);
        break;
      case "squeeze":
        stroke(on, [[x + side * rx, y - ry * 0.7], [x - side * rx, y], [x + side * rx, y + ry * 0.7]], line, BRIGHT);
        break;
    }
  }
  const x = middle(MOUTH_HEIGHT) + shiftX, y = ground - height * MOUTH_HEIGHT;
  const wide = size * 0.06;
  switch (pose.mouth) {
    case "none":
      break;
    case "smile":
      stroke(on, arc(x, y - size * 0.01, wide, size * 0.03), line * 0.8, BRIGHT);
      break;
    case "flat":
      stroke(on, [[x - wide * 0.8, y], [x + wide * 0.8, y]], line * 0.8, BRIGHT);
      break;
    case "open":
      ellipse(on, x, y, wide * 0.7, size * 0.045, BRIGHT);
      break;
    case "wavy":
      stroke(on, [-1, -0.5, 0, 0.5, 1].map((at, index) => [x + at * wide, y + (index % 2 ? -1 : 1) * size * 0.012] as const), line * 0.8, BRIGHT);
      break;
  }
}

/** What floats at its top right: dots while it thinks, a question mark, or sleep. */
function drawExtra(on: Painter, pose: Pose, right: number, top: number): void {
  const { size } = on;
  const x = Math.min(right, size * 0.8), y = top;
  if (pose.extra === "dots") {
    const dots = [[0, 0.02, 0.016], [0.05, -0.05, 0.024], [0.12, -0.13, 0.034]] as const;
    for (const [dx, dy, radius] of dots.slice(0, pose.extraCount)) ellipse(on, x + dx * size, y + dy * size, radius * size, radius * size, EXTRA);
  } else if (pose.extra === "question") {
    const line = size * 0.032, cx = x + size * 0.06, cy = y - size * 0.08, r = size * 0.05;
    stroke(on, [[cx - r, cy - r * 0.4], [cx - r * 0.5, cy - r], [cx + r * 0.5, cy - r], [cx + r, cy - r * 0.3], [cx, cy + r * 0.5], [cx, cy + r * 0.9]], line, EXTRA);
    ellipse(on, cx, cy + r * 1.9, line * 0.6, line * 0.6, EXTRA);
  } else if (pose.extra === "sleep") {
    const letters = [[-0.06, -0.01, 0.022], [0.01, -0.11, 0.03], [0.11, -0.23, 0.038]] as const;
    for (const [dx, dy, half] of letters.slice(0, pose.extraCount)) {
      const cx = x + dx * size, cy = y + dy * size, h = half * size;
      stroke(on, [[cx - h, cy - h], [cx + h, cy - h], [cx - h, cy + h], [cx + h, cy + h]], size * 0.022, EXTRA);
    }
  }
}
