// One-file SDK apps (app/apps/evenhub/sdk/single-file.ts): the manifest
// checks, and that the package written here is read back by the real
// .ehpk reader, zstd decoder included.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { loader } = require("./helpers/load-typescript.cjs");

const load = loader({ Math, Number, Array, DataView, RegExp, JSON, String, URL, Map, Object }, { fzstd: require("fzstd"), "upng-js": require("upng-js") });
const single = load("app/apps/evenhub/sdk/single-file.ts");
const ehpk = load("app/apps/evenhub/ehpk.ts");
const { SDK_API_VERSION } = load("app/apps/evenhub/sdk/host.ts");

const page = (manifest, body = "<p>hi</p>") =>
  `<!doctype html><html><head><script type="${single.SDK_MANIFEST_SCRIPT_TYPE}">${manifest}</script></head><body>${body}</body></html>`;

test("the manifest API ceiling matches the host's API version", () => {
  assert.equal(single.SDK_MANIFEST_MAX_API, SDK_API_VERSION);
});

test("a good manifest gives a title, a package ID from the title, and permissions", () => {
  const app = single.parseSingleFileApp(page('{ "title": "My Timer 2", "sdk": 1, "version": "1.2", "permissions": [{ "name": "network", "whitelist": ["api.example.com"] }] }'));
  assert.equal(app.title, "My Timer 2");
  assert.equal(app.packageId, "sdk.app.my-timer-2");
  assert.equal(app.version, "1.2");
  assert.equal(app.permissions.length, 1);
  assert.equal(app.permissions[0].name, "network");
  const plain = single.parseSingleFileApp(page('{"title":"Hello"}'));
  assert.equal(plain.version, "1");
  assert.equal(plain.permissions.length, 0);
});

test("single-quoted and spaced script attributes are found; other pages are not apps", () => {
  const html = `<script defer type = 'application/faceclaw-manifest+json' >{"title":"A"}</script >`;
  assert.equal(single.parseSingleFileApp(html).title, "A");
  assert.equal(single.looksLikeSingleFileApp("<html><body>plain</body></html>"), false);
  assert.equal(single.looksLikeSingleFileApp(html), true);
  assert.throws(() => single.parseSingleFileApp("<html></html>"), /manifest/);
});

test("bad manifests are refused with a message that says what to fix", () => {
  const cases = [
    ["{not json", /valid JSON/],
    ["[1]", /JSON object/],
    ['{"title":""}', /title/],
    [`{"title":"${"x".repeat(32)}"}`, /title/],
    ['{"title":"caf\u00e9"}', /ASCII/],
    ['{"title":"!!!"}', /letter or digit/],
    ['{"title":"A","sdk":2}', /needs SDK 2/],
    ['{"title":"A","sdk":"1"}', /whole number/],
    ['{"title":"A","version":"1 2"}', /version/],
  ];
  for (const [manifest, pattern] of cases) assert.throws(() => single.parseSingleFileApp(page(manifest)), pattern, manifest);
  const huge = page('{"title":"A"}', "x".repeat(single.SDK_SINGLE_FILE_MAX_BYTES));
  assert.throws(() => single.parseSingleFileApp(huge), /over 2 MB/);
});

test("the package written here is read back by the real reader", () => {
  const html = page('{"title":"Round Trip","permissions":[{"name":"g2-microphone"}]}', "<p>\u00e9\u4e2d</p>" + "y".repeat(300000));
  const archive = ehpk.parseEhpk(single.packSingleFileApp(html));
  assert.deepEqual([...archive.files.keys()].sort(), ["app.json", "dist/index.html"]);
  const packed = ehpk.utf8Decode(archive.files.get("dist/index.html"));
  assert.equal(packed, single.withNetworkPolicy(html, single.parseSingleFileApp(html)));
  assert.ok(packed.endsWith(html.slice(html.indexOf("<script"))));
  const manifest = ehpk.parseManifest(ehpk.utf8Decode(archive.files.get("app.json")));
  assert.equal(manifest.packageId, "sdk.app.round-trip");
  assert.equal(manifest.name, "Round Trip");
  assert.equal(manifest.entrypoint, "index.html");
  assert.equal(manifest.permissions[0].name, "g2-microphone");
});

test("a page is given a network policy that matches its permissions", () => {
  const policyOf = (manifest) => single.singleFileContentSecurityPolicy(single.parseSingleFileApp(page(manifest)));
  const none = policyOf('{"title":"A"}');
  assert.match(none, /^default-src 'self' 'unsafe-inline' 'unsafe-eval' data: blob:$/);
  const listed = policyOf('{"title":"A","permissions":[{"name":"network","whitelist":["api.example.com","https://b.example.org/path","bad host\\"><script>"]}]}');
  assert.ok(listed.includes("https://api.example.com wss://api.example.com https://b.example.org wss://b.example.org"));
  assert.ok(!listed.includes("script") && !listed.includes('"'));
  assert.equal(policyOf('{"title":"A","permissions":[{"name":"network"}]}'), null);
  // The microphone permission does not open the network.
  assert.equal(policyOf('{"title":"A","permissions":[{"name":"g2-microphone"}]}'), none);

  const app = single.parseSingleFileApp(page('{"title":"A"}'));
  const inHead = single.withNetworkPolicy(page('{"title":"A"}'), app);
  assert.match(inHead, /^<!doctype html><html><head><meta http-equiv="Content-Security-Policy" content="default-src [^"]*"><script/);
  const noHead = single.withNetworkPolicy('<!doctype html>\n<script type="application/faceclaw-manifest+json">{"title":"A"}</script>', app);
  assert.match(noHead, /^<!doctype html>\n<meta http-equiv="Content-Security-Policy"/);
  const open = single.parseSingleFileApp(page('{"title":"A","permissions":[{"name":"network"}]}'));
  assert.equal(single.withNetworkPolicy("<head></head>", open), "<head></head>");
});

test("stored zstd frames decode at the block boundaries", () => {
  const { decompress } = require("fzstd");
  for (const length of [0, 1, 131071, 131072, 131073, 400000]) {
    const content = new Uint8Array(length);
    for (let i = 0; i < length; i++) content[i] = (i * 31) & 0xff;
    const decoded = decompress(single.zstdStore(content));
    assert.equal(decoded.length, length);
    assert.equal(Buffer.compare(Buffer.from(decoded), Buffer.from(content)), 0, `length ${length}`);
  }
});

test("the bundled example is a valid one-file app", () => {
  const html = fs.readFileSync(path.join(__dirname, "../sdk/examples/hello.html"), "utf8");
  const app = single.parseSingleFileApp(html);
  assert.equal(app.title, "Hello");
  assert.equal(ehpk.parseEhpk(single.packSingleFileApp(html)).files.size, 2);
});
