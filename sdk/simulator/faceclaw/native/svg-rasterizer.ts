/**
 * Browser twin of app/native/svg-rasterizer.ts for the simulator: draws an
 * icon's SVG on a canvas and reads it back as gray. It has to answer at once
 * (the phone's does), so it draws the shapes itself instead of loading the
 * SVG as a picture, which a browser only does later. It knows the shapes the
 * app's icons use: path, circle, ellipse, rect, line, polyline, polygon, and
 * groups of them. Keep the export in step with the phone file.
 */
import { GrayImage } from "../../../../app/graphics/image";

/** The box an icon is drawn in when its SVG names none. */
const DEFAULT_VIEW_BOX = [0, 0, 24, 24];
const RGBA_BYTES = 4;
const ALPHA_OFFSET = 3;
const WHITE = "#fff";

let canvas: HTMLCanvasElement | null = null;

function number(element: Element, name: string, fallback = 0): number {
  const value = Number(element.getAttribute(name));
  return Number.isFinite(value) && element.hasAttribute(name) ? value : fallback;
}

/** The outline of one shape, or null for an element that is not a shape. */
function outline(element: Element): Path2D | null {
  const path = new Path2D();
  switch (element.tagName.toLowerCase()) {
    case "path":
      return new Path2D(element.getAttribute("d") ?? "");
    case "circle":
      path.arc(number(element, "cx"), number(element, "cy"), number(element, "r"), 0, 2 * Math.PI);
      return path;
    case "ellipse":
      path.ellipse(number(element, "cx"), number(element, "cy"), number(element, "rx"), number(element, "ry"), 0, 0, 2 * Math.PI);
      return path;
    case "rect": {
      const radius = number(element, "rx", number(element, "ry"));
      path.roundRect(number(element, "x"), number(element, "y"), number(element, "width"), number(element, "height"), radius);
      return path;
    }
    case "line":
      path.moveTo(number(element, "x1"), number(element, "y1"));
      path.lineTo(number(element, "x2"), number(element, "y2"));
      return path;
    case "polyline":
    case "polygon": {
      const points = (element.getAttribute("points") ?? "").trim().split(/[\s,]+/).map(Number);
      for (let i = 0; i + 1 < points.length; i += 2) {
        if (i === 0) path.moveTo(points[i]!, points[i + 1]!);
        else path.lineTo(points[i]!, points[i + 1]!);
      }
      if (element.tagName.toLowerCase() === "polygon") path.closePath();
      return path;
    }
    default:
      return null;
  }
}

/** Draw an element and its children, all stroked or all filled (see rasterizeSvg). */
function draw(context: CanvasRenderingContext2D, element: Element, stroked: boolean): void {
  const shape = outline(element);
  if (shape && stroked) context.stroke(shape);
  else if (shape) context.fill(shape);
  for (const child of Array.from(element.children)) draw(context, child, stroked);
}

export function rasterizeSvg(svg: string, size: number, strokeWidth: number): GrayImage | null {
  const root = new DOMParser().parseFromString(svg, "image/svg+xml").documentElement;
  if (!root || root.tagName.toLowerCase() !== "svg") return null;
  const box = (root.getAttribute("viewBox") ?? "").trim().split(/[\s,]+/).map(Number);
  const [left, top, width, height] = box.length === 4 && box.every(Number.isFinite) ? box : DEFAULT_VIEW_BOX;
  if (!(width! > 0 && height! > 0)) return null;
  canvas ??= document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context) return null;
  context.clearRect(0, 0, size, size);
  context.save();
  context.scale(size / width!, size / height!);
  context.translate(-left!, -top!);
  context.fillStyle = WHITE;
  context.strokeStyle = WHITE;
  context.lineWidth = strokeWidth;
  context.lineCap = "round";
  context.lineJoin = "round";
  // As the phone's IconRenderer: an icon whose root says fill="none" (Lucide's) is stroked throughout; any other is filled.
  draw(context, root, root.getAttribute("fill") === "none");
  context.restore();
  const rgba = context.getImageData(0, 0, size, size).data;
  const image = new GrayImage(size, size, 0);
  for (let i = 0; i < size * size; i++) image.pixels[i] = rgba[i * RGBA_BYTES + ALPHA_OFFSET]!;
  return image;
}
