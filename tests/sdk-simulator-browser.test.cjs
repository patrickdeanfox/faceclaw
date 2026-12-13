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
