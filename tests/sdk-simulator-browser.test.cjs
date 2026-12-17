// The simulator page in a real browser: an app paints and takes a gesture,
// alone and inside Faceclaw's own shell, and every built-in app opens. This
// needs a browser driver the repo does not carry, so the tests are skipped
// unless two environment variables say where one is:
//   FACECLAW_PLAYWRIGHT  the folder of a playwright-core package
//   FACECLAW_BROWSER     a Chromium (or headless shell) executable
// Only Chromium is tried. Nothing here runs on a phone or the glasses.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const { pathToFileURL } = require("node:url");

const PLAYWRIGHT = process.env.FACECLAW_PLAYWRIGHT || "";
const BROWSER = process.env.FACECLAW_BROWSER || "";
const SKIP = PLAYWRIGHT && BROWSER && fs.existsSync(PLAYWRIGHT) && fs.existsSync(BROWSER)
  ? false : "set FACECLAW_PLAYWRIGHT and FACECLAW_BROWSER to run the simulator in a browser";
const PAGE = pathToFileURL(path.join(__dirname, "../sdk/simulator/index.html")).href;
const VIEWPORT = { width: 1500, height: 1300 };
/** Long enough for the page to load its fonts and an app to draw; and for one gesture to be answered. */
const LOAD_MS = 2500;
const STEP_MS = 700;
const TEST_TIMEOUT_MS = 180000;
/** Examples that draw at once, each with a gesture that changes what it shows, so one more frame must follow. */
const EXAMPLES = [["hello.html", "Tap"], ["today.html", "Scroll down"], ["scan.html", "Tap"]];
const RUNNING_ALONE = /^Running\. \d+ frames? drawn, no errors\.$/;
const RUNNING_INSIDE = /^Running inside Faceclaw\. \d+ frames? drawn, no errors\.$/;

/** Open the page with these address options, run `use`, and fail on anything the page threw. */
async function withPage(query, use) {
  const browser = await require(PLAYWRIGHT).chromium.launch({ executablePath: BROWSER, args: ["--no-sandbox"] });
  const errors = [];
  try {
    const page = await browser.newPage({ viewport: VIEWPORT });
    page.on("pageerror", (error) => errors.push(error.message));
    await page.goto(PAGE + query);
    await page.waitForTimeout(LOAD_MS);
    await use(page);
  } finally {
    await browser.close();
  }
  assert.deepEqual(errors, [], "the page threw");
}
const status = async (page) => (await page.textContent("#finding")).trim();
const frames = async (page) => Number(/(\d+) frames?/.exec(await status(page))[1]);
async function press(page, name) {
  await page.getByRole("button", { name, exact: true }).first().click();
  await page.waitForTimeout(STEP_MS);
}
/** How many of the display's pixels are lit. */
const litPixels = (page) => page.evaluate(() => {
  const screen = document.getElementById("screen");
  const data = screen.getContext("2d").getImageData(0, 0, screen.width, screen.height).data;
  let lit = 0;
  for (let at = 1; at < data.length; at += 4) if (data[at] > 0) lit++;
  return lit;
});

test("an example paints and answers a gesture, running alone", { skip: SKIP, timeout: TEST_TIMEOUT_MS }, async () => {
  for (const [example, gesture] of EXAMPLES) {
    await withPage(`?app=${example}`, async (page) => {
      assert.match(await status(page), RUNNING_ALONE, example);
      assert.ok(await litPixels(page) > 0, `${example} lit nothing`);
      const before = await frames(page);
      await press(page, gesture);
      assert.ok(await frames(page) > before, `${example} did not draw after "${gesture}"`);
    });
  }
});

/** A one-file app that reads the tilt and stores which ways the head has leaned and how often it was tapped. */
const TILT_APP = `<!doctype html><html><head><meta charset="utf-8">
<script type="application/faceclaw-manifest+json">{ "title": "Tilt", "sdk": 1 }</script></head><body><script>
var sdk = window.faceclawSdk, seen = {}, taps = 0;
function draw() {
  sdk.store.set("shown", "SEEN" + Object.keys(seen).sort().join("") + " TAPS" + taps);
  sdk.begin();
  sdk.text(0, 40, sdk.canvas.width, 40, 15, sdk.FONTS.BODY, sdk.ALIGN.CENTER, 0, "SEEN" + Object.keys(seen).sort().join("") + " TAPS" + taps);
  sdk.present();
}
sdk.run({
  init: function () {
    sdk.motion.onSample(function (sample) {
      var way = sample.roll > 15 ? "R" : sample.roll < -15 ? "L" : sample.pitch > 15 ? "U" : sample.pitch < -15 ? "D" : "";
      if (way && !seen[way]) { seen[way] = true; draw(); }
    });
    sdk.motion.start().then(draw);
  },
  event: function (event) { if (event === sdk.EVENT.TAP) { taps++; draw(); } }
});
</script></body></html>`;
const ARROWS = ["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"];

test("the arrow keys tilt the head for an app reading motion, and Space taps", { skip: SKIP, timeout: TEST_TIMEOUT_MS }, async () => {
  await withPage("", async (page) => {
    await page.evaluate((html) => startApp(html), TILT_APP);
    await page.waitForTimeout(LOAD_MS);
    for (const key of ARROWS) {
      await page.keyboard.down(key);
      await page.waitForTimeout(STEP_MS);
      await page.keyboard.up(key);
      await page.waitForTimeout(STEP_MS);
    }
    assert.deepEqual(await page.evaluate(() => keyTilt), { pitch: 0, roll: 0 }, "the head came back level");
    await page.keyboard.press("Space");
    await page.waitForTimeout(STEP_MS);
    assert.equal(await page.evaluate(() => storeGet("shown")), "SEENDLRU TAPS1");
    // With the Motion tab's switch off the arrows are a paired keyboard again: right is a tap for this app.
    await page.evaluate(() => document.getElementById("keyTilt").click());
    await page.keyboard.press("ArrowRight");
    await page.waitForTimeout(STEP_MS);
    assert.equal(await page.evaluate(() => storeGet("shown")), "SEENDLRU TAPS2");
  });
  // An app that never asked for motion keeps the arrows as a paired keyboard.
  await withPage("?app=hello.html", async (page) => {
    const before = await frames(page);
    await page.keyboard.press("ArrowRight");
    await page.waitForTimeout(STEP_MS);
    const afterArrow = await frames(page);
    assert.ok(afterArrow > before, "the arrow key did not reach the app as a gesture");
    assert.deepEqual(await page.evaluate(() => keysHeld), {}, "the arrow key tilted the head");
    await page.keyboard.press("Space");
    await page.waitForTimeout(STEP_MS);
    assert.ok(await frames(page) > afterArrow, "Space did not tap");
  });
});

test("the same examples paint and answer a gesture inside Faceclaw's shell", { skip: SKIP, timeout: TEST_TIMEOUT_MS }, async () => {
  for (const [example, gesture] of EXAMPLES) {
    await withPage(`?app=${example}&in=faceclaw`, async (page) => {
      assert.match(await status(page), RUNNING_INSIDE, example);
      assert.ok(await litPixels(page) > 0, `${example} lit nothing`);
      const before = await frames(page);
      await press(page, gesture);
      assert.ok(await frames(page) > before, `${example} did not draw after "${gesture}"`);
      const windows = await page.evaluate(() => faceclaw.windows());
      assert.equal(windows.filter((open) => open.foreground).length, 1, "one window is in front");
    });
  }
});

test("the display and focus switches drive the shell", { skip: SKIP, timeout: TEST_TIMEOUT_MS }, async () => {
  await withPage("?app=hello.html&in=faceclaw", async (page) => {
    await page.evaluate(() => document.getElementById("screenOn").click());
    await page.waitForTimeout(STEP_MS);
    assert.equal(await page.evaluate(() => faceclaw.screenOn()), false);
    assert.equal(await litPixels(page), 0, "a sleeping display is dark");
    await page.evaluate(() => document.getElementById("screenOn").click());
    await page.waitForTimeout(STEP_MS);
    assert.ok(await litPixels(page) > 0, "the display woke");
    await page.evaluate(() => document.getElementById("inFront").click());
    await page.waitForTimeout(STEP_MS);
    assert.equal(await page.evaluate(() => faceclaw.oneFileAppInFront()), false);
  });
});

test("every built-in app opens in Faceclaw's shell without an error", { skip: SKIP, timeout: TEST_TIMEOUT_MS }, async () => {
  await withPage("?in=faceclaw", async (page) => {
    assert.ok(await litPixels(page) > 0, "the launcher lit nothing");
    const ids = await page.evaluate(() => FACECLAW_REQUIRE(FACECLAW_ENTRY).simApps().map((app) => app.appId).filter((id) => id !== "launcher"));
    assert.ok(ids.length >= 20, `only ${ids.length} apps`);
    for (const id of ids) {
      await page.evaluate((appId) => faceclaw.launch(appId), id);
      await page.waitForTimeout(STEP_MS);
    }
    const failures = await page.evaluate(() => Array.from(document.getElementById("events").children).map((line) => line.textContent).filter((text) => /Faceclaw: /.test(text)));
    assert.deepEqual(failures, [], "an app reported an error");
  });
});

/** Lit pixels in a rectangle given in the glasses' 640 x 480 pixels, whatever size the page draws the display at. */
const litIn = (page, rect) => page.evaluate((box) => {
  const screen = document.getElementById("screen");
  const scaleX = screen.width / 640, scaleY = screen.height / 480;
  const data = screen.getContext("2d").getImageData(Math.round(box.x * scaleX), Math.round(box.y * scaleY),
    Math.round(box.width * scaleX), Math.round(box.height * scaleY)).data;
  let lit = 0;
  for (let at = 1; at < data.length; at += 4) if (data[at] > 0) lit++;
  return lit;
}, rect);
/** Halo's band below its top row, left of the wheel's strip (the middle that stays empty at rest), and the strip. */
const HALO_MIDDLE = { x: 20, y: 140, width: 480, height: 230 };
const HALO_STRIP = { x: 576, y: 96, width: 64, height: 288 };
const gesture = async (page, type) => {
  await page.evaluate((name) => faceclaw.gesture(name, "ring"), type);
  await page.waitForTimeout(STEP_MS);
};

test("Halo: the middle is empty at rest, a swipe opens the picker on the wheel, and the switcher names the open apps", { skip: SKIP, timeout: TEST_TIMEOUT_MS }, async () => {
  await withPage("?in=faceclaw", async (page) => {
    assert.ok(await litIn(page, HALO_STRIP) > 0, "the wheel's hairline is drawn");
    assert.equal(await litIn(page, HALO_MIDDLE), 0, "nothing sits in the middle at rest");
    await gesture(page, "scroll-down");
    assert.ok(await litIn(page, HALO_MIDDLE) > 0, "the picker's names show beside the wheel");
    await gesture(page, "double-click");
    assert.equal(await litIn(page, HALO_MIDDLE), 0, "a double tap folds the picker away");
    await page.evaluate(() => faceclaw.launch("timer"));
    await page.waitForTimeout(STEP_MS);
    await gesture(page, "double-click");
    const switcher = await litIn(page, HALO_MIDDLE);
    assert.ok(switcher > 0, "the switcher names the open apps");
    await gesture(page, "scroll-up");
    await gesture(page, "click");
    assert.ok(await litIn(page, HALO_MIDDLE) > 0, "choosing Apps opens the picker");
  });
});
