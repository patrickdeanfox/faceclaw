// The app SDK's canvas (app/apps/evenhub/sdk/canvas.ts): each drawing
// operation, the per-frame budgets, and that malformed input is skipped.
const test = require("node:test");
const assert = require("node:assert/strict");

const {
  paintSdkFrame, parseSdkFrame, SDK_OP, SDK_MAX_OPS, SDK_MAX_TEXT_OPS, SDK_MAX_IMAGE_PIXELS,
} = require("../.test-build/app/apps/evenhub/sdk/canvas.js");
const { nibbleToGray } = require("../.test-build/app/graphics/image.js");

const SIZE = { width: 64, height: 48 };
const FULL = nibbleToGray(15);

// A font whose every character is a solid 4x6 block, so text is easy to find.
const GLYPH_WIDTH = 4;
const blockFont = {
  lineHeight: 6,
  measureLine: (text) => text.length * GLYPH_WIDTH,
  drawText(image, x, y, text, value) { image.fillRect(x, y, text.length * GLYPH_WIDTH, 6, value); },
};
const fonts = () => blockFont;

function paint(frame) {
  return paintSdkFrame(frame, SIZE, fonts);
}
function lit(image) {
  let count = 0;
  for (let y = 0; y < image.height; y++) for (let x = 0; x < image.width; x++) if (image.getPixel(x, y) !== 0) count++;
  return count;
}
function base64(bytes) {
  return Buffer.from(bytes).toString("base64");
}

test("a frame must be a list of lists", () => {
  assert.equal(parseSdkFrame("x"), null);
  assert.equal(parseSdkFrame([1]), null);
  assert.deepEqual(parseSdkFrame([[SDK_OP.fillRect, 0, 0, 1, 1, 15]]), [[SDK_OP.fillRect, 0, 0, 1, 1, 15]]);
});

test("fillRect fills exactly its area at the asked level", () => {
  const { image, skipped } = paint([[SDK_OP.fillRect, 2, 3, 10, 5, 15]]);
  assert.equal(skipped, 0);
  assert.equal(lit(image), 50);
  assert.equal(image.getPixel(2, 3), FULL);
  assert.equal(image.getPixel(11, 7), FULL);
  assert.equal(image.getPixel(12, 7), 0);
  assert.equal(paint([[SDK_OP.fillRect, 0, 0, 1, 1, 7]]).image.getPixel(0, 0), nibbleToGray(7));
});

test("strokeRect leaves the inside empty", () => {
  const { image } = paint([[SDK_OP.strokeRect, 0, 0, 10, 10, 2, 15]]);
  assert.equal(lit(image), 100 - 36);
  assert.equal(image.getPixel(5, 5), 0);
  assert.equal(image.getPixel(1, 5), FULL);
});

test("a rounded rectangle cuts its corners and keeps its middle", () => {
  const { image } = paint([[SDK_OP.fillRoundRect, 0, 0, 20, 20, 6, 15]]);
  assert.equal(image.getPixel(0, 0), 0);
  assert.equal(image.getPixel(19, 19), 0);
  assert.equal(image.getPixel(10, 0), FULL);
  assert.equal(image.getPixel(0, 10), FULL);
  const outline = paint([[SDK_OP.strokeRoundRect, 0, 0, 20, 20, 6, 2, 15]]).image;
  assert.equal(outline.getPixel(10, 10), 0);
  assert.equal(outline.getPixel(10, 0), FULL);
  assert.equal(outline.getPixel(0, 0), 0);
});

test("circles are centred, symmetric and about the right area", () => {
  const { image } = paint([[SDK_OP.fillCircle, 20, 20, 10, 15]]);
  assert.equal(image.getPixel(20, 20), FULL);
  assert.equal(image.getPixel(10, 20), FULL);
  assert.equal(image.getPixel(30, 20), FULL);
  assert.equal(image.getPixel(11, 11), 0);
  const area = lit(image);
  assert.ok(Math.abs(area - Math.PI * 10.5 * 10.5) < 25, `area ${area}`);
  for (let y = 10; y <= 30; y++) assert.equal(image.getPixel(20 - 7, y), image.getPixel(20 + 7, y));
  const ring = paint([[SDK_OP.strokeCircle, 20, 20, 10, 2, 15]]).image;
  assert.equal(ring.getPixel(20, 20), 0);
  assert.equal(ring.getPixel(10, 20), FULL);
});

test("a triangle fills about half its bounding box", () => {
  const { image } = paint([[SDK_OP.fillTriangle, 0, 0, 40, 0, 0, 40, 15]]);
  const area = lit(image);
  assert.ok(Math.abs(area - 800) < 60, `area ${area}`);
  assert.equal(image.getPixel(2, 2), FULL);
  assert.equal(image.getPixel(39, 39), 0);
});

test("a thick line covers its width; a thin one is one pixel", () => {
  const thick = paint([[SDK_OP.line, 5, 20, 45, 20, 4, 15]]).image;
  assert.equal(lit(thick), 40 * 4);
  const thin = paint([[SDK_OP.line, 5, 20, 45, 20, 1, 15]]).image;
  assert.equal(lit(thin), 41);
});

test("text is aligned within its box and clipped to it", () => {
  const left = paint([[SDK_OP.text, 10, 10, 40, 6, 15, 0, 0, 0, "ab"]]).image;
  assert.equal(left.getPixel(10, 10), FULL);
  assert.equal(left.getPixel(18, 10), 0);
  const centre = paint([[SDK_OP.text, 10, 10, 40, 6, 15, 0, 1, 0, "ab"]]).image;
  assert.equal(centre.getPixel(10, 10), 0);
  assert.equal(centre.getPixel(26, 10), FULL);
  const right = paint([[SDK_OP.text, 10, 10, 40, 6, 15, 0, 2, 0, "ab"]]).image;
  assert.equal(right.getPixel(49, 10), FULL);
  assert.equal(right.getPixel(41, 10), 0);
  const clipped = paint([[SDK_OP.text, 10, 10, 6, 6, 15, 0, 0, 0, "abcdef"]]).image;
  assert.equal(lit(clipped), 36);
  const twoLines = paint([[SDK_OP.text, 0, 0, 40, 20, 15, 0, 0, 10, "a\nb"]]).image;
  assert.equal(twoLines.getPixel(0, 0), FULL);
  assert.equal(twoLines.getPixel(0, 7), 0);
  assert.equal(twoLines.getPixel(0, 10), FULL);
});

test("a 4-bit bitmap draws its levels and treats 15 as see-through", () => {
  const frame = [[SDK_OP.fillRect, 0, 0, 4, 1, 3], [SDK_OP.bitmap4, 0, 0, 3, 1, base64([0x5f, 0xe0])]];
  const { image, skipped } = paint(frame);
  assert.equal(skipped, 0);
  assert.equal(image.getPixel(0, 0), nibbleToGray(5));
  assert.equal(image.getPixel(1, 0), nibbleToGray(3));
  assert.equal(image.getPixel(2, 0), nibbleToGray(14));
});

test("a 1-bit mask draws set bits in the given level", () => {
  const { image } = paint([[SDK_OP.bitmap1, 0, 0, 9, 1, base64([0b10000001, 0b10000000]), 9]]);
  assert.equal(image.getPixel(0, 0), nibbleToGray(9));
  assert.equal(image.getPixel(1, 0), 0);
  assert.equal(image.getPixel(7, 0), nibbleToGray(9));
  assert.equal(image.getPixel(8, 0), nibbleToGray(9));
});

test("malformed operations are skipped and counted, never drawn partly", () => {
  const bad = [
    ["nope", 1, 2, 3],
    [SDK_OP.fillRect, 0, 0, 5],
    [SDK_OP.fillRect, 0, 0, 5, 5, 16],
    [SDK_OP.fillRect, 0, 0, "5", 5, 15],
    [SDK_OP.fillRect, 0, 0, 1e9, 5, 15],
    [SDK_OP.fillRect, 0, 0, NaN, 5, 15],
    [SDK_OP.text, 0, 0, 10, 10, 15, 9, 0, 0, "x"],
    [SDK_OP.text, 0, 0, 10, 10, 15, 0, 5, 0, "x"],
    [SDK_OP.text, 0, 0, 10, 10, 15, 0, 0, 0, 42],
    [SDK_OP.bitmap4, 0, 0, 4, 1, base64([0x12])],
    [SDK_OP.bitmap4, 0, 0, 2, 1, "!!"],
    [SDK_OP.bitmap1, 0, 0, 65, 1, base64(new Array(9).fill(255)), 15],
  ];
  const { image, skipped } = paint(bad);
  assert.equal(skipped, bad.length);
  assert.equal(lit(image), 0);
});

test("drawing off the canvas is clipped, not an error", () => {
  const { image, skipped } = paint([
    [SDK_OP.fillRect, -10, -10, 20, 20, 15],
    [SDK_OP.fillCircle, 64, 48, 10, 15],
    [SDK_OP.line, -50, -50, 200, 200, 3, 15],
  ]);
  assert.equal(skipped, 0);
  assert.equal(image.getPixel(0, 0), FULL);
});

test("budgets: operations, text and image pixels", () => {
  const many = new Array(SDK_MAX_OPS + 5).fill([SDK_OP.fillRect, 0, 0, 1, 1, 15]);
  assert.equal(paint(many).skipped, 5);
  const texts = new Array(SDK_MAX_TEXT_OPS + 3).fill([SDK_OP.text, 0, 0, 10, 6, 15, 0, 0, 0, "a"]);
  assert.equal(paint(texts).skipped, 3);
  const side = 256;
  const big = [SDK_OP.bitmap4, 0, 0, side, side, base64(new Uint8Array((side / 2) * side))];
  const fits = Math.floor(SDK_MAX_IMAGE_PIXELS / (side * side));
  assert.equal(paint(new Array(fits + 1).fill(big)).skipped, 1);
});
