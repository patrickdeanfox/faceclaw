/**
 * The page side of the app SDK: a script injected into every app page, after
 * the Faceclaw extensions script, that defines `window.faceclawSdk`.
 *
 * An app draws by calling begin(), drawing functions, then present(); it gets
 * input through onEvent() or the `event` callback of run(). The script only
 * builds a frame and posts it; the host (sdk/host.ts, sdk/canvas.ts) checks
 * and paints it. Operation names, limits, methods and event numbers must be
 * kept in sync with those two files.
 *
 * Plain ES5 with no dependencies, as the other injected scripts are.
 */
export const FACECLAW_SDK_SCRIPT = `
(function () {
  if (window.faceclawSdk) return;
  var CHANNEL = "faceclawSdk";
  var API_VERSION = 1;
  var OP = { line: "ln", fillRect: "fr", strokeRect: "sr", fillRoundRect: "frr", strokeRoundRect: "srr",
    fillCircle: "fc", strokeCircle: "sc", fillTriangle: "ft", text: "tx", bitmap4: "b4", bitmap1: "b1", highlight: "hl", companion: "cp" };
  var LIMITS = { ops: 512, textOps: 64, imageOps: 64, imagePixels: 131072, textLength: 2000 };
  var EVENT = { TAP: 0, PREVIOUS: 1, NEXT: 2, DOUBLE_TAP: 3, LONG_PRESS: 9, HOLD_END: 12, LEFT: 13, RIGHT: 14 };
  // What a key does on a ready-made screen, so a keyboard still works there while the app takes keys.
  var SCREEN_KEYS = { ArrowUp: 1, ArrowDown: 2, Enter: 0, ArrowRight: 0, Escape: 3, ArrowLeft: 3 };
  var FONTS = { BODY: 0, SMALL: 1, LARGE: 2, TITLE: 3, CAPTION: 4, READOUT: 5 };
  var ALIGN = { LEFT: 0, CENTER: 1, RIGHT: 2 };
  var DEFAULT_INTERVAL_MS = 40;
  var MIN_INTERVAL_MS = 20;
  var MAX_INTERVAL_MS = 60000;

  var pending = {};
  var nextId = 1;
  window.__fcSdkResolve = function (id, ok, value) {
    var entry = pending[id];
    if (!entry) return;
    delete pending[id];
    if (ok) entry[0](value);
    else entry[1](new Error(String(value)));
  };
  function call(method, params) {
    return new Promise(function (resolve, reject) {
      var id = nextId++;
      pending[id] = [resolve, reject];
      window.__faceclawEvenHub.postMessage(CHANNEL, JSON.stringify([method].concat(params || [])), id);
    });
  }

  // ---- errors and logs ----
  // Everything an app prints or throws goes to its log on the phone, where the
  // assistant can read it; an uncaught error also takes over the glasses
  // window, so a broken app is never just a blank screen.
  var LOG = { lineLength: 500, burst: 40, windowMs: 10000 };
  var logTimes = [];
  function describe(value) {
    if (value && value.stack && value.message) return String(value.message);
    if (typeof value === "string") return value;
    try { return JSON.stringify(value); } catch (e) { return String(value); }
  }
  // A loop that fails on every tick must not flood the phone: at most
  // LOG.burst lines and errors together in any LOG.windowMs.
  function allowed() {
    var now = Date.now();
    while (logTimes.length && now - logTimes[0] > LOG.windowMs) logTimes.shift();
    if (logTimes.length >= LOG.burst) return false;
    logTimes.push(now);
    return true;
  }
  function sendLog(level, parts) {
    if (!allowed()) return;
    var text = Array.prototype.map.call(parts, describe).join(" ").slice(0, LOG.lineLength);
    try { window.__faceclawEvenHub.postMessage(CHANNEL, JSON.stringify(["log", level, text]), 0); } catch (e) {}
  }
  var errorCount = 0;
  function reportError(error) {
    if (!allowed()) return;
    var text = describe(error && error.message ? error.message : error).slice(0, LOG.lineLength) || "unknown error";
    // A frame drawn just before the error is still on its way; it must not arrive after and hide the error screen.
    errorCount++;
    try { window.__faceclawEvenHub.postMessage(CHANNEL, JSON.stringify(["error", text]), 0); } catch (e) {}
  }
  if (window.console) {
    [["log", "info"], ["info", "info"], ["warn", "warn"], ["error", "error"]].forEach(function (pair) {
      var original = window.console[pair[0]];
      window.console[pair[0]] = function () {
        sendLog(pair[1], arguments);
        if (original) return original.apply(window.console, arguments);
      };
    });
  }
  if (window.addEventListener) {
    window.addEventListener("error", function (event) { reportError((event && (event.error || event.message)) || "script error"); });
    window.addEventListener("unhandledrejection", function (event) { reportError(event && event.reason); });
  }

  var listeners = {};
  function on(name, cb) {
    (listeners[name] || (listeners[name] = [])).push(cb);
    return function () {
      var arr = listeners[name];
      var i = arr ? arr.indexOf(cb) : -1;
      if (i >= 0) arr.splice(i, 1);
    };
  }
  function emit(name, data) {
    var arr = (listeners[name] || []).slice();
    for (var i = 0; i < arr.length; i++) {
      try { arr[i](data); } catch (e) { reportError(e); }
    }
  }

  var canvas = { width: 576, height: 452 };
  window.__fcSdkEvent = function (name, data) {
    if (name === "resize" && data) { canvas.width = data.width; canvas.height = data.height; }
    // A ready-made screen that is showing takes the input and the redraw; the app's own listeners wait.
    var screen = uiStack.length ? uiStack[uiStack.length - 1] : null;
    if (screen && name === "input") {
      // Screens know four gestures: with four-way input on, right selects and left goes back.
      var gesture = data.event === EVENT.RIGHT ? EVENT.TAP : data.event === EVENT.LEFT ? EVENT.DOUBLE_TAP : data.event;
      try { screen.event(gesture, data.source); } catch (e) { reportError(e); }
      return;
    }
    if (screen && name === "key") {
      if (data.down && SCREEN_KEYS.hasOwnProperty(data.key)) {
        try { screen.event(SCREEN_KEYS[data.key], "keyboard"); } catch (e) { reportError(e); }
      }
      return;
    }
    emit(name, data);
    if (screen && name === "resize") uiDraw();
  };

  var frame = null;
  var counts = null;
  var lastSent = null;
  function push(op) {
    if (!frame) throw new Error("faceclawSdk: draw between begin() and present()");
    if (frame.length >= LIMITS.ops) return false;
    frame.push(op);
    return true;
  }
  function base64(bytes) {
    var chars = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    var out = "";
    for (var i = 0; i < bytes.length; i += 3) {
      var a = bytes[i], b = i + 1 < bytes.length ? bytes[i + 1] : 0, c = i + 2 < bytes.length ? bytes[i + 2] : 0;
      out += chars[a >> 2] + chars[((a & 3) << 4) | (b >> 4)];
      out += i + 1 < bytes.length ? chars[((b & 15) << 2) | (c >> 6)] : "=";
      out += i + 2 < bytes.length ? chars[c & 63] : "=";
    }
    return out;
  }
  function image(name, x, y, w, h, bytes, rowBytes, extra) {
    if (!bytes || bytes.length !== rowBytes * h) throw new Error("faceclawSdk: image data must be " + (rowBytes * h) + " bytes");
    if (counts.images >= LIMITS.imageOps || counts.pixels + w * h > LIMITS.imagePixels) return false;
    var op = [name, x, y, w, h, base64(bytes)];
    if (extra !== undefined) op.push(extra);
    if (!push(op)) return false;
    counts.images++;
    counts.pixels += w * h;
    return true;
  }

  // The creature the assistant shows. It moves in steps and comes to rest, so that a drawn frame stays the same once it has.
  // Keep in sync with sdk/canvas.ts and with movesForMs in app/ui/companion/poses.ts.
  var COMPANION = { minSize: 24, maxSize: 200, stepMs: 200, settlesMs: 2000, listensMs: 10000, movesOn: ["thinking", "working"] };
  var companionMood = "";
  var companionSince = 0;
  function companionAt(mood) {
    var now = Date.now();
    if (mood !== companionMood) { companionMood = mood; companionSince = now; }
    var passed = Math.floor((now - companionSince) / COMPANION.stepMs) * COMPANION.stepMs;
    if (COMPANION.movesOn.indexOf(mood) >= 0) return passed;
    return Math.min(passed, mood === "listening" ? COMPANION.listensMs : COMPANION.settlesMs);
  }

  var started = null;
  function start() {
    if (!started) {
      started = call("start").then(function (info) {
        canvas.width = info.width;
        canvas.height = info.height;
        return canvas;
      });
    }
    return started;
  }

  var timer = null;
  var intervalMs = DEFAULT_INTERVAL_MS;
  var app = null;
  var lastTick = 0;
  function tick() {
    var now = Date.now();
    var elapsed = now - lastTick;
    lastTick = now;
    // While a ready-made screen is showing it owns the canvas; the app's render waits.
    if (app && app.render && !uiStack.length) {
      try { app.render(elapsed); } catch (e) { reportError(e); }
    }
  }
  function schedule() {
    if (timer !== null) { clearInterval(timer); timer = null; }
    if (app && intervalMs > 0) timer = setInterval(tick, intervalMs);
  }

  var sdk = {
    apiVersion: API_VERSION,
    EVENT: EVENT,
    FONTS: FONTS,
    ALIGN: ALIGN,
    LIMITS: LIMITS,
    canvas: canvas,
    start: start,
    begin: function () { frame = []; counts = { text: 0, images: 0, pixels: 0 }; },
    present: function () {
      if (!frame) throw new Error("faceclawSdk: present() without begin()");
      var json = JSON.stringify(frame);
      frame = null;
      // An unchanged frame costs nothing: the host already has it.
      if (json === lastSent) return;
      lastSent = json;
      var errorsBefore = errorCount;
      start().then(function () {
        // Overtaken by an error: drop it, and forget it so the same frame drawn again is sent.
        if (errorCount !== errorsBefore) { if (lastSent === json) lastSent = null; return; }
        window.__faceclawEvenHub.postMessage(CHANNEL, '["present",' + json + ']', 0);
      });
    },
    line: function (x0, y0, x1, y1, width, gray) { return push([OP.line, x0, y0, x1, y1, width, gray]); },
    fillRect: function (x, y, w, h, gray) { return push([OP.fillRect, x, y, w, h, gray]); },
    strokeRect: function (x, y, w, h, line, gray) { return push([OP.strokeRect, x, y, w, h, line, gray]); },
    fillRoundRect: function (x, y, w, h, radius, gray) { return push([OP.fillRoundRect, x, y, w, h, radius, gray]); },
    strokeRoundRect: function (x, y, w, h, radius, line, gray) { return push([OP.strokeRoundRect, x, y, w, h, radius, line, gray]); },
    fillCircle: function (cx, cy, radius, gray) { return push([OP.fillCircle, cx, cy, radius, gray]); },
    strokeCircle: function (cx, cy, radius, line, gray) { return push([OP.strokeCircle, cx, cy, radius, line, gray]); },
    fillTriangle: function (x0, y0, x1, y1, x2, y2, gray) { return push([OP.fillTriangle, x0, y0, x1, y1, x2, y2, gray]); },
    highlight: function (x, y, w, h, radius) { return push([OP.highlight, x, y, w, h, radius === undefined ? Math.floor(h / 2) : radius]); },
    companion: function (x, y, size, mood) {
      var name = mood === undefined ? "resting" : String(mood);
      if (name !== "resting" && MOODS.indexOf(name) < 0) throw new Error("faceclawSdk: no companion mood " + name);
      if (!(size >= COMPANION.minSize && size <= COMPANION.maxSize)) throw new Error("faceclawSdk: companion size must be " + COMPANION.minSize + " to " + COMPANION.maxSize);
      if (counts && (counts.images >= LIMITS.imageOps || counts.pixels + size * size > LIMITS.imagePixels)) return false;
      if (!push([OP.companion, x, y, size, companionAt(name), name])) return false;
      counts.images++;
      counts.pixels += size * size;
      return true;
    },
    text: function (x, y, w, h, gray, font, align, lineSpacing, text) {
      var value = String(text);
      if (value.length > LIMITS.textLength || counts.text >= LIMITS.textOps) return false;
      if (!push([OP.text, x, y, w, h, gray, font || 0, align || 0, lineSpacing || 0, value])) return false;
      counts.text++;
      return true;
    },
    bitmap4: function (x, y, w, h, pixels) { return image(OP.bitmap4, x, y, w, h, pixels, (w + 1) >> 1); },
    bitmap1: function (x, y, w, h, mask, gray) { return image(OP.bitmap1, x, y, w, h, mask, (w + 7) >> 3, gray); },
    wrapText: function (text, font, width) { return call("wrapText", [String(text), font || 0, width]); },
    onEvent: function (cb) { return on("input", function (data) { cb(data.event, data.source); }); },
    onResize: function (cb) { return on("resize", cb); },
    setInterval: function (ms) {
      intervalMs = ms === 0 ? 0 : Math.max(MIN_INTERVAL_MS, Math.min(MAX_INTERVAL_MS, ms | 0));
      schedule();
      return intervalMs;
    },
    run: function (definition) {
      if (app) throw new Error("faceclawSdk: run() was already called");
      app = definition || {};
      if (app.event) sdk.onEvent(app.event);
      if (app.stop) window.addEventListener("pagehide", app.stop);
      return start().then(function () {
        // Reported here: an error thrown inside a promise callback would otherwise vanish.
        if (app.init) {
          try { app.init(canvas); } catch (e) { reportError(e); }
        }
        lastTick = Date.now();
        schedule();
        return canvas;
      });
    }
  };

  // ---- phone services ----
  // These ride on calls the host already answers for EvenHub apps (storage,
  // microphone) and on the Faceclaw extensions (voice input, compass, buzzer,
  // assistant tools); only the model call is the SDK's own.
  var AI = { promptLength: 8000, systemLength: 2000, maxTokens: 1024 };
  var MIC_FORMAT = { sampleRate: 16000, channels: 1, format: "s16le" };
  function stock(method, data) {
    return window.flutter_inappwebview.callHandler("evenAppMessage", JSON.stringify({ method: method, data: data || {} }));
  }
  function extensions() {
    var ext = window.getFaceclawExtensions ? window.getFaceclawExtensions() : null;
    if (!ext) throw new Error("faceclawSdk: the Faceclaw extensions are missing");
    return ext;
  }

  // The glasses' state in the SDK's own words; a value the phone has not learned yet is null.
  function deviceStatus(raw) {
    var status = raw || {};
    return {
      connected: status.connectType === "connected",
      worn: typeof status.isWearing === "boolean" ? status.isWearing : null,
      battery: typeof status.batteryLevel === "number" ? status.batteryLevel : null,
      charging: !!status.isCharging
    };
  }

  // ---- location ----
  // The phone's own position, through the stock location calls (apps/evenhub/session.ts). A value the phone
  // did not report (speed and heading when standing still, or on a single reading) is null.
  var LOCATION = { intervalMs: 1000 };
  var LOCATION_REFUSED = "faceclawSdk: no location; declare the location permission in the manifest and allow it on the phone";
  function numberOrNull(value) { return typeof value === "number" && isFinite(value) ? value : null; }
  function locationFix(raw) {
    return { latitude: Number(raw.latitude), longitude: Number(raw.longitude), accuracy: numberOrNull(raw.accuracy),
      speed: numberOrNull(raw.speed), heading: numberOrNull(raw.heading), time: numberOrNull(raw.timestamp) };
  }
  var locationWatchers = 0;

  // ---- photo ----
  // A picture the wearer chooses on the phone, shrunk and turned into the 16 grays bitmap4 draws. The page's own file
  // input does the choosing, which the web view answers on both phones (apps/evenhub/file-chooser.ts on Android). A web
  // view only opens a picker after a touch, so the page first shows a button on the phone for the wearer to tap.
  // gamma: keep in sync with PHOTO_GAMMA in app/native/image-files.ts. topLevel: level 15 is see-through in bitmap4
  // (SDK_BITMAP4_TRANSPARENT in sdk/canvas.ts), so a photo uses the 15 levels under it.
  var PHOTO = { accept: "image/*", gamma: 2.2, topLevel: 14 };
  var PHOTO_TEXT = { prompt: "Choose a photo for the glasses", choose: "Choose a photo", cancel: "Cancel" };
  var PHOTO_STYLE = {
    cover: "position:fixed;left:0;top:0;right:0;bottom:0;z-index:2147483647;background:#111;color:#fff;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:20px;padding:24px;font:18px sans-serif;text-align:center",
    choose: "font:inherit;padding:16px 28px;border:0;border-radius:10px;background:#fff;color:#111",
    cancel: "font:inherit;padding:12px 24px;border:1px solid #777;border-radius:10px;background:transparent;color:#fff"
  };
  var LUMA = { red: 0.299, green: 0.587, blue: 0.114 };
  // Floyd-Steinberg: the share of a pixel's rounding error passed to each neighbour.
  var DITHER = { right: 7 / 16, downLeft: 3 / 16, down: 5 / 16, downRight: 1 / 16 };
  var RGBA_BYTES = 4;
  var BYTE_MAX = 255;
  var photoBusy = false;
  // RGBA bytes to bitmap4 data: gray by brightness, darkened to suit the display, dithered to its levels.
  function photoFromRgba(rgba, w, h) {
    if (!(w > 0 && h > 0) || !rgba || rgba.length !== w * h * RGBA_BYTES) throw new Error("faceclawSdk: fromRgba needs " + RGBA_BYTES + " bytes per pixel");
    var light = new Float32Array(w * h);
    var i, x, y;
    for (i = 0; i < w * h; i++) {
      var at = i * RGBA_BYTES;
      var luma = (rgba[at] * LUMA.red + rgba[at + 1] * LUMA.green + rgba[at + 2] * LUMA.blue) / BYTE_MAX;
      light[i] = Math.pow(luma, PHOTO.gamma) * (rgba[at + 3] / BYTE_MAX) * PHOTO.topLevel;
    }
    var rowBytes = (w + 1) >> 1;
    var pixels = new Uint8Array(rowBytes * h);
    for (y = 0; y < h; y++) {
      for (x = 0; x < w; x++) {
        i = y * w + x;
        var level = Math.max(0, Math.min(PHOTO.topLevel, Math.round(light[i])));
        var error = light[i] - level;
        if (x + 1 < w) light[i + 1] += error * DITHER.right;
        if (y + 1 < h) {
          if (x > 0) light[i + w - 1] += error * DITHER.downLeft;
          light[i + w] += error * DITHER.down;
          if (x + 1 < w) light[i + w + 1] += error * DITHER.downRight;
        }
        pixels[y * rowBytes + (x >> 1)] |= x & 1 ? level : level << 4;
      }
    }
    return { width: w, height: h, pixels: pixels };
  }
  // The largest size inside maxW x maxH that keeps the shape, never larger than the picture or one frame's image budget.
  function photoFit(w, h, maxW, maxH) {
    var scale = Math.min(1, maxW / w, maxH / h, Math.sqrt(LIMITS.imagePixels / (w * h)));
    return { width: Math.max(1, Math.floor(w * scale)), height: Math.max(1, Math.floor(h * scale)) };
  }
  function photoButton(label, style) {
    var button = document.createElement("button");
    button.type = "button";
    button.textContent = label;
    button.style.cssText = style;
    return button;
  }
  // Covers the phone page with one question until the wearer picks a file or says no.
  function photoAsk(prompt) { return chooseOnPhone(prompt, PHOTO.accept, PHOTO_TEXT.choose, "faceclawSdk: no photo was chosen"); }
  // A sheet over the app's page on the phone with one button that opens the phone's own chooser. Resolves with the File.
  function chooseOnPhone(prompt, accept, chooseLabel, noneMessage) {
    return new Promise(function (resolve, reject) {
      var cover = document.createElement("div");
      var text = document.createElement("div");
      var input = document.createElement("input");
      var choose = photoButton(chooseLabel, PHOTO_STYLE.choose);
      var cancel = photoButton(PHOTO_TEXT.cancel, PHOTO_STYLE.cancel);
      function close() { if (cover.parentNode) cover.parentNode.removeChild(cover); }
      function none() { close(); reject(new Error(noneMessage)); }
      cover.style.cssText = PHOTO_STYLE.cover;
      text.textContent = prompt;
      input.type = "file";
      input.accept = accept;
      input.hidden = true;
      input.onchange = function () {
        var file = input.files && input.files[0];
        if (!file) { none(); return; }
        close();
        resolve(file);
      };
      input.addEventListener("cancel", none);
      choose.onclick = function () { input.click(); };
      cancel.onclick = none;
      cover.appendChild(text);
      cover.appendChild(choose);
      cover.appendChild(cancel);
      cover.appendChild(input);
      (document.body || document.documentElement).appendChild(cover);
    });
  }
  function photoDecode(file, maxW, maxH) {
    return new Promise(function (resolve, reject) {
      var address = URL.createObjectURL(file);
      var picture = new Image();
      picture.onload = function () {
        try {
          var size = photoFit(picture.naturalWidth, picture.naturalHeight, maxW, maxH);
          var surface = document.createElement("canvas");
          surface.width = size.width;
          surface.height = size.height;
          var context = surface.getContext("2d");
          context.drawImage(picture, 0, 0, size.width, size.height);
          var photo = photoFromRgba(context.getImageData(0, 0, size.width, size.height).data, size.width, size.height);
          photo.file = file;
          resolve(photo);
        } catch (error) { reject(error); }
        URL.revokeObjectURL(address);
      };
      picture.onerror = function () {
        URL.revokeObjectURL(address);
        reject(new Error("faceclawSdk: that file is not a picture this phone can read"));
      };
      picture.src = address;
    });
  }

  // ---- motion ----
  // Tilt comes from the glasses' accelerometer: at rest it points up, +x forward, +y to the wearer's left, +z through the top of
  // the head (app/native/imu-types.ts). There is no turn rate, so a level left-right head turn cannot be seen.
  // eventType: keep in sync with IMU_DATA_REPORT_EVENT in apps/evenhub/session.ts. pace is the firmware's report code, not Hz.
  // The nod numbers are first guesses, not yet tuned on the glasses.
  var MOTION = { eventType: 8, pace: 200, smoothing: 0.3, baseline: 0.02,
    nod: { dipDegrees: 10, returnDegrees: 4, minMs: 120, maxMs: 1200, restMs: 400 } };
  var DEGREES_PER_RADIAN = 180 / Math.PI;
  var motion = { pitch: null, roll: null, level: null, dipAt: 0, lastNodAt: 0 };
  function motionSample(raw) {
    var x = Number(raw.x) || 0, y = Number(raw.y) || 0, z = Number(raw.z) || 0;
    // The firmware sends all-zero samples when the stream is not really running.
    if (!(Math.sqrt(x * x + y * y + z * z) > 0.000001)) return;
    var pitch = Math.atan2(x, Math.sqrt(y * y + z * z)) * DEGREES_PER_RADIAN;
    var roll = Math.atan2(y, z) * DEGREES_PER_RADIAN;
    motion.pitch = motion.pitch === null ? pitch : motion.pitch + MOTION.smoothing * (pitch - motion.pitch);
    motion.roll = motion.roll === null ? roll : motion.roll + MOTION.smoothing * (roll - motion.roll);
    emit("motion", { x: x, y: y, z: z, pitch: motion.pitch, roll: motion.roll });
    motionNod(Date.now());
  }
  // A nod is the head dipping below where it has been resting and coming back, within a short time.
  function motionNod(now) {
    var nod = MOTION.nod;
    if (motion.level === null) { motion.level = motion.pitch; return; }
    var below = motion.level - motion.pitch;
    if (motion.dipAt === 0) {
      if (below >= nod.dipDegrees && now - motion.lastNodAt >= nod.restMs) motion.dipAt = now;
      else motion.level += MOTION.baseline * (motion.pitch - motion.level);
      return;
    }
    if (now - motion.dipAt > nod.maxMs) { motion.dipAt = 0; motion.level = motion.pitch; return; }
    if (below <= nod.returnDegrees) {
      var held = now - motion.dipAt;
      motion.dipAt = 0;
      if (held >= nod.minMs) { motion.lastNodAt = now; emit("motionGesture", "nod"); }
    }
  }

  var micOffset = 0;
  function micFrame(bytes) {
    if (!bytes || !bytes.length) return;
    var samples = new Int16Array(bytes.length >> 1);
    for (var i = 0; i < samples.length; i++) {
      var value = bytes[2 * i] | (bytes[2 * i + 1] << 8);
      samples[i] = value >= 0x8000 ? value - 0x10000 : value;
    }
    var frame = { samples: samples, sampleRate: MIC_FORMAT.sampleRate, channels: MIC_FORMAT.channels, sampleOffset: micOffset };
    micOffset += samples.length;
    emit("mic", frame);
  }
  // Host events arrive through one global that the stock EvenHub SDK also
  // assigns; sit in front of whatever the page puts there so both hear them.
  var pageListener = typeof window._listenEvenAppMessage === "function" ? window._listenEvenAppMessage : null;
  function hostMessage(message) {
    try {
      var data = message && message.data;
      if (message && message.method === "evenHubEvent" && data && data.type === "audioEvent" && data.jsonData) {
        micFrame(data.jsonData.audioPcm);
      }
      if (message && message.method === "deviceStatusChanged" && data) emit("device", deviceStatus(data));
      if (message && message.method === "appLocationChanged" && data) emit("location", locationFix(data));
      if (message && message.method === "evenHubEvent" && data && data.type === "sysEvent" && data.jsonData &&
          data.jsonData.eventType === MOTION.eventType) {
        motionSample(data.jsonData.iMUData || {});
      }
    } catch (e) { if (window.console) console.error(e); }
    if (pageListener) return pageListener(message);
  }
  Object.defineProperty(window, "_listenEvenAppMessage", {
    configurable: true,
    get: function () { return hostMessage; },
    set: function (fn) { pageListener = typeof fn === "function" ? fn : null; }
  });

  sdk.store = {
    get: function (key) {
      return stock("getLocalStorage", { key: String(key) }).then(function (value) { return value ? String(value) : null; });
    },
    set: function (key, value) { return stock("setLocalStorage", { key: String(key), value: String(value) }).then(function () { return true; }); },
    remove: function (key) { return stock("setLocalStorage", { key: String(key), value: "" }).then(function () { return true; }); }
  };
  sdk.mic = {
    onFrames: function (cb) { return on("mic", cb); },
    start: function () {
      return stock("audioControl", { isOpen: true }).then(function (allowed) {
        if (!allowed) throw new Error("faceclawSdk: no microphone permission; declare g2-microphone in the manifest");
        micOffset = 0;
        return MIC_FORMAT;
      });
    },
    stop: function () { return stock("audioControl", { isOpen: false }).then(function () { return { ok: true }; }); }
  };
  sdk.voice = {
    dictate: function () {
      var ext = extensions();
      return new Promise(function (resolve, reject) {
        var off = ext.addTextInputListener(function (event) { off(); resolve(String((event && event.text) || "")); });
        ext.startVoiceInput().then(function (opened) {
          if (!opened) { off(); reject(new Error("faceclawSdk: voice input is not available right now")); }
        }, function (error) { off(); reject(error); });
      });
    }
  };
  sdk.ai = {
    LIMITS: AI,
    ask: function (prompt, options) {
      var text = String(prompt == null ? "" : prompt);
      var system = String((options && options.system) || "");
      if (!text) return Promise.reject(new Error("faceclawSdk: ai.ask needs a prompt"));
      if (text.length > AI.promptLength) return Promise.reject(new Error("faceclawSdk: the prompt is over " + AI.promptLength + " characters"));
      if (system.length > AI.systemLength) return Promise.reject(new Error("faceclawSdk: the system text is over " + AI.systemLength + " characters"));
      return call("aiAsk", [{ prompt: text, system: system, maxTokens: (options && options.maxTokens) || 0 }]);
    }
  };
  // ---- more input ----
  var keyListeners = 0;
  sdk.input = {
    // Left and right arrive as EVENT.LEFT and EVENT.RIGHT instead of back and select.
    directional: function (on) { return call("setDirectional", [!!on]); },
    onKey: function (cb) {
      var off = on("key", cb);
      if (++keyListeners === 1) call("setKeys", [true]);
      var done = false;
      return function () {
        if (done) return;
        done = true;
        off();
        if (--keyListeners === 0) call("setKeys", [false]);
      };
    },
    // Text typed or spoken into the app from the phone, the watch or the voice dialog.
    onText: function (cb) { return extensions().addTextInputListener(function (data) { cb(data.text, !!data.submit); }); }
  };
  sdk.tools = function (list) { extensions().setAssistantTools(list || []); };
  sdk.compass = function (cb) { return extensions().addCompassListener(cb); };
  sdk.buzz = function (steps) { return extensions().playBuzzer(steps || []); };
  // ---- sound ----
  // Keep in sync with MOODS in app/ui/voice-moods.ts, SIGNALS in app/ui/signals.ts and GUIDE_KINDS in app/ui/guides/guide-voice.ts.
  var MOODS = ["listening", "thinking", "working", "done", "unsure", "error", "happy", "sad", "sleepy", "surprised"];
  var SIGNALS = ["yes", "no", "attention", "needs-input", "waiting", "alert"];
  var GUIDE_KINDS = ["bearing", "nearness"];
  var guides = 0;
  sdk.sound = {
    MOODS: MOODS.slice(),
    SIGNALS: SIGNALS.slice(),
    // A short robot sound.
    say: function (mood) { return call("soundSay", [mood]); },
    // A short sound with one meaning, the same every time.
    signal: function (signal) { return call("soundSignal", [signal]); },
    // Beeps that follow a reading until stopped; a new guide ends the one before. "bearing" takes degrees off the target, minus
    // when facing left of it; "nearness" takes 0 (far) to 1 (here). set(null) is no reading. Old readings fall silent by themselves.
    guide: function (kind) {
      if (GUIDE_KINDS.indexOf(kind) < 0) throw new Error("faceclawSdk: sound.guide is " + GUIDE_KINDS.join(" or "));
      var id = ++guides;
      call("guideStart", [id, kind]);
      return {
        set: function (reading) { call("guideSet", [id, reading]); },
        stop: function () { call("guideStop", [id]); }
      };
    }
  };
  sdk.keepScreenOn = function (keepOn) { extensions().setKeepScreenOn(!!keepOn); };
  sdk.quit = function () { extensions().quit(); };

  // ---- beyond the app ----
  sdk.notify = function (text) { return call("notify", [String(text)]); };
  sdk.attention = function (on) { extensions().setAttention(!!on); };
  sdk.openApp = function (title) { return call("openApp", [String(title)]); };
  // Even is the creature on the main screen. moves() lists what it can do (nothing when there is none); do(name) resolves true when
  // the move was played to its end, false when it was not done. Keep in sync with SDK_EVEN_MIN_INTERVAL_MS in sdk/host.ts.
  sdk.even = {
    moves: function () { return call("evenMoves", []); },
    do: function (name) { return call("evenDo", [String(name)]); },
    // Even does something with a box of this app's screen. The box is the app's to show or remove at once: these only say whether Even did it.
    bring: function (box, options) { return call("evenBox", ["bring", box, options && options.by, options && options.from]); },
    away: function (box, options) { return call("evenBox", ["away", box, options && options.by, options && options.to]); },
    point: function (box) { return call("evenBox", ["point", box]); },
    pat: function (box) { return call("evenBox", ["pat", box]); }
  };

  // ---- lifecycle and device ----
  sdk.device = function () { return stock("getGlassesInfo").then(function (info) { return deviceStatus(info && info.status); }); };
  sdk.onDevice = function (cb) { return on("device", cb); };
  // "visible" and "hidden" follow the app being in front with the display on;
  // "focused" and "blurred" follow it also holding input.
  // ---- location ----
  sdk.location = {
    // One reading. Rejects when the app has no permission or the phone has no position to give.
    get: function () {
      return stock("getAppLocation").then(function (raw) {
        if (!raw) throw new Error(LOCATION_REFUSED);
        return locationFix(raw);
      });
    },
    // A reading about every options.intervalMs until the returned promise's stop function is called.
    watch: function (cb, options) {
      var off = on("location", cb);
      var done = false;
      function stop() {
        if (done) return;
        done = true;
        off();
        if (--locationWatchers === 0) stock("stopAppLocationUpdates");
      }
      locationWatchers++;
      return stock("startAppLocationUpdates", { intervalMs: Number(options && options.intervalMs) || LOCATION.intervalMs }).then(function (started) {
        if (!started) { stop(); throw new Error(LOCATION_REFUSED); }
        return stop;
      });
    }
  };
  // ---- photo ----
  sdk.photo = {
    // Asks the wearer, on the phone, for a picture. Resolves with { width, height, pixels, file }: pixels is ready for
    // sdk.bitmap4, file is the picture as chosen. Rejects when the wearer says no or the manifest lacks the permission.
    pick: function (options) {
      if (photoBusy) return Promise.reject(new Error("faceclawSdk: a photo is already being chosen"));
      photoBusy = true;
      var maxW = Number(options && options.width) || canvas.width || Infinity;
      var maxH = Number(options && options.height) || canvas.height || Infinity;
      var prompt = String((options && options.prompt) || PHOTO_TEXT.prompt);
      return call("photoRequest").then(function () { return photoAsk(prompt); })
        .then(function (file) { return photoDecode(file, maxW, maxH); })
        .then(function (photo) { photoBusy = false; return photo; }, function (error) { photoBusy = false; throw error; });
    },
    // The same conversion for a picture the app already has as RGBA bytes: { width, height, pixels }.
    fromRgba: photoFromRgba
  };
  // ---- captions ----
  // Live text from Faceclaw's own speech engine. Each line is { text, final, speaker, loudness, pauseAfter }:
  // text is the whole phrase so far and replaces the line before until final is true.
  sdk.captions = {
    start: function () { return call("captionsStart"); },
    stop: function () { return call("captionsStop"); },
    onLine: function (cb) { return on("caption", cb); }
  };
  // ---- the phone's own data ----
  // What Faceclaw's Weather, Calendar, Notifications and Music apps show. Each needs its manifest permission
  // (location for the weather, then calendar, notifications, media) and rejects with the reason when it cannot answer.
  sdk.weather = { get: function () { return call("weatherGet"); } };
  // options: { max, days }, both optional.
  sdk.calendar = { upcoming: function (options) { return call("calendarUpcoming", [options || {}]); } };
  sdk.notifications = { list: function (max) { return call("notificationsList", max ? [max] : []); } };
  sdk.media = {
    now: function () { return call("mediaNow"); },
    playPause: function () { return call("mediaCommand", ["playPause"]); },
    next: function () { return call("mediaCommand", ["next"]); },
    previous: function () { return call("mediaCommand", ["previous"]); }
  };
  // ---- things the phone does ----
  // Text in another language into English, by the wearer's model. options: { from: "Spanish" }, optional.
  sdk.translate = function (text, options) { return call("translate", [text, options || {}]); };
  // Opens a web address in the phone's browser. Needs the network permission, and a host its whitelist allows.
  sdk.openUrl = function (url) { return call("openUrl", [url]); };
  // Has the wearer scan a QR code with the phone's camera; resolves with its text. Needs the camera permission.
  sdk.scan = function () { return call("scan"); };
  // Text files. Both need the files permission.
  var FILES = { accept: "text/*,.txt,.md,.json,.csv", maxBytes: 200000 };
  var FILES_TEXT = { prompt: "Choose a text file for the glasses", choose: "Choose a file" };
  var fileBusy = false;
  sdk.files = {
    // Writes text to the phone's Downloads folder, under the app's name. Resolves with where it went.
    save: function (name, text) { return call("fileSave", [name, text]); },
    // Asks the wearer, on the phone, for a text file. Resolves with { name, text }.
    pick: function (options) {
      if (fileBusy) return Promise.reject(new Error("faceclawSdk: a file is already being chosen"));
      fileBusy = true;
      var prompt = String((options && options.prompt) || FILES_TEXT.prompt);
      return call("filePickRequest").then(function () { return chooseOnPhone(prompt, FILES.accept, FILES_TEXT.choose, "faceclawSdk: no file was chosen"); })
        .then(function (file) {
          if (file.size > FILES.maxBytes) throw new Error("faceclawSdk: the file is over " + FILES.maxBytes + " bytes");
          return file.text().then(function (text) { return { name: file.name, text: text }; });
        })
        .then(function (found) { fileBusy = false; return found; }, function (error) { fileBusy = false; throw error; });
    }
  };
  // ---- motion ----
  sdk.motion = {
    start: function () {
      return stock("imuControl", { isOpen: true, reportFrq: MOTION.pace }).then(function (started) {
        if (!started) throw new Error("faceclawSdk: motion is not available on this phone");
        motion.pitch = motion.roll = motion.level = null;
        motion.dipAt = 0;
        return true;
      });
    },
    stop: function () { return stock("imuControl", { isOpen: false }).then(function () { return true; }); },
    onSample: function (cb) { return on("motion", cb); },
    onGesture: function (cb) { return on("motionGesture", cb); }
  };
  sdk.onLifecycle = function (cb) { return extensions().addWindowLifecycleListener(function (event) { cb(event && event.type); }); };

  // ---- ready-made screens ----
  // A screen made here takes over drawing and input until it is closed, so
  // every app scrolls, selects and goes back the same way: previous and next
  // move, tap chooses, double tap goes back. Screens stack; closing one
  // shows the one beneath, and closing the last hands the canvas back to the
  // app (sdk.ui.onIdle tells it to redraw).
  // Laid out in Halo's style, as Faceclaw's own screens are: a small dim
  // label at the top, rows that fill when chosen (sdk.highlight), the big
  // value as a readout, and one quiet hint line naming the gestures.
  var UI = { margin: 20, labelHeight: 26, rowHeight: 36, rowGap: 3, rowInset: 12, lineHeight: 30, hintHeight: 24,
    ink: 15, dim: 9, faint: 4, lineThickness: 3, buttonWidth: 150, buttonHeight: 40, gap: 24, readoutHeight: 84 };
  var HINTS = {
    list: "Swipe to move · Tap to choose · Double tap to go back",
    confirm: "Swipe to choose · Tap to answer",
    reader: "Swipe or tap to turn · Double tap to go back",
    progress: ""
  };
  var NEWLINE = String.fromCharCode(10);
  var uiStack = [];
  function uiTop() { return uiStack.length ? uiStack[uiStack.length - 1] : null; }
  function uiDraw() { var screen = uiTop(); if (screen) { sdk.begin(); screen.draw(); sdk.present(); } }
  function uiTitle(text) {
    if (!text) return UI.margin;
    sdk.text(UI.margin, UI.margin - 8, canvas.width - 2 * UI.margin, UI.labelHeight, UI.dim, FONTS.CAPTION, ALIGN.LEFT, 0, String(text));
    return UI.margin - 8 + UI.labelHeight;
  }
  function uiHint(text) {
    if (text) sdk.text(UI.margin, canvas.height - UI.hintHeight, canvas.width - 2 * UI.margin, UI.hintHeight, UI.dim, FONTS.CAPTION, ALIGN.LEFT, 0, text);
  }
  function uiShow(screen) {
    uiStack.push(screen);
    start().then(uiDraw);
    return screen;
  }
  function uiClose(screen) {
    var index = screen ? uiStack.indexOf(screen) : uiStack.length - 1;
    if (index < 0) return;
    uiStack.splice(index, 1);
    if (uiTop()) uiDraw(); else emit("uiIdle", null);
  }
  function uiBack(screen, options) {
    if (options.onBack) options.onBack(); else uiClose(screen);
  }
  function label(item) { return item && typeof item === "object" ? String(item.label) : String(item); }

  sdk.ui = {
    active: function () { return uiStack.length > 0; },
    close: function () { uiClose(null); },
    closeAll: function () { uiStack = []; emit("uiIdle", null); },
    onIdle: function (cb) { return on("uiIdle", cb); },
    redraw: uiDraw,

    list: function (options) {
      var screen = {
        items: options.items || [],
        selected: Math.max(0, options.selected | 0),
        first: 0,
        setItems: function (items, selected) {
          screen.items = items || [];
          screen.selected = Math.max(0, Math.min(screen.items.length - 1, selected === undefined ? screen.selected : selected | 0));
          if (uiTop() === screen) uiDraw();
        },
        draw: function () {
          var top = uiTitle(options.title);
          var pitch = UI.rowHeight + UI.rowGap;
          var rows = Math.max(1, Math.floor((canvas.height - top - UI.hintHeight + UI.rowGap) / pitch));
          if (screen.selected < screen.first) screen.first = screen.selected;
          if (screen.selected >= screen.first + rows) screen.first = screen.selected - rows + 1;
          var left = UI.margin - UI.rowInset, width = canvas.width - 2 * left;
          if (!screen.items.length) {
            sdk.text(UI.margin, top + 4, width, UI.rowHeight, UI.dim, FONTS.SMALL, ALIGN.LEFT, 0, String(options.empty || "Nothing here"));
            uiHint(HINTS.list);
            return;
          }
          for (var row = 0; row < rows && screen.first + row < screen.items.length; row++) {
            var index = screen.first + row, y = top + row * pitch, item = screen.items[index], chosen = index === screen.selected;
            var detail = item && typeof item === "object" && item.detail != null ? String(item.detail) : "";
            sdk.text(left + UI.rowInset, y + 6, width - 2 * UI.rowInset, UI.rowHeight - 8, UI.ink, FONTS.SMALL, ALIGN.LEFT, 0, label(item));
            if (detail) sdk.text(left + UI.rowInset, y + 8, width - 2 * UI.rowInset, UI.rowHeight - 8, UI.dim, FONTS.CAPTION, ALIGN.RIGHT, 0, detail);
            if (chosen) sdk.highlight(left, y, width, UI.rowHeight);
          }
          uiHint(HINTS.list);
        },
        event: function (event) {
          var count = screen.items.length;
          if (event === EVENT.PREVIOUS && screen.selected > 0) { screen.selected--; uiDraw(); }
          else if (event === EVENT.NEXT && screen.selected < count - 1) { screen.selected++; uiDraw(); }
          else if (event === EVENT.TAP && count && options.onSelect) options.onSelect(screen.selected, screen.items[screen.selected]);
          else if (event === EVENT.DOUBLE_TAP) uiBack(screen, options);
        }
      };
      return uiShow(screen);
    },

    confirm: function (options) {
      var screen = {
        yes: !!options.defaultYes,
        lines: [],
        draw: function () {
          var top = uiTitle(options.title), width = canvas.width - 2 * UI.margin;
          sdk.text(UI.margin, top + 6, width, 3 * UI.lineHeight, UI.ink, FONTS.BODY, ALIGN.LEFT, UI.lineHeight, screen.lines.slice(0, 3).join(NEWLINE));
          var y = canvas.height - UI.hintHeight - 8 - UI.buttonHeight;
          [[options.no || "No", !screen.yes], [options.yes || "Yes", screen.yes]].forEach(function (button, index) {
            var x = UI.margin + index * (UI.buttonWidth + UI.gap);
            sdk.text(x, y + 9, UI.buttonWidth, UI.buttonHeight - 9, UI.ink, FONTS.SMALL, ALIGN.CENTER, 0, String(button[0]));
            if (button[1]) sdk.highlight(x, y, UI.buttonWidth, UI.buttonHeight);
            else sdk.strokeRoundRect(x, y, UI.buttonWidth, UI.buttonHeight, UI.buttonHeight / 2, 2, UI.faint);
          });
          uiHint(HINTS.confirm);
        },
        event: function (event) {
          if (event === EVENT.PREVIOUS && screen.yes) { screen.yes = false; uiDraw(); }
          else if (event === EVENT.NEXT && !screen.yes) { screen.yes = true; uiDraw(); }
          else if (event === EVENT.TAP) { var chosen = screen.yes; uiClose(screen); if (chosen ? options.onYes : options.onNo) (chosen ? options.onYes : options.onNo)(); }
          else if (event === EVENT.DOUBLE_TAP) { uiClose(screen); if (options.onNo) options.onNo(); }
        }
      };
      start().then(function () { return sdk.wrapText(String(options.message || ""), FONTS.BODY, canvas.width - 2 * UI.margin); })
        .then(function (lines) { screen.lines = lines; if (uiTop() === screen) uiDraw(); });
      return uiShow(screen);
    },

    reader: function (options) {
      var screen = {
        lines: [String(options.loading || "")],
        first: 0,
        rows: function () { return Math.max(1, Math.floor((canvas.height - UI.margin - UI.labelHeight - UI.hintHeight) / UI.lineHeight)); },
        setText: function (text) {
          return start().then(function () { return sdk.wrapText(String(text), FONTS.BODY, canvas.width - 2 * UI.margin); }).then(function (lines) {
            screen.lines = lines.length ? lines : [""];
            screen.first = 0;
            if (uiTop() === screen) uiDraw();
          });
        },
        draw: function () {
          var top = uiTitle(options.title), rows = screen.rows(), width = canvas.width - 2 * UI.margin;
          sdk.text(UI.margin, top + 4, width, rows * UI.lineHeight, UI.ink, FONTS.BODY, ALIGN.LEFT, UI.lineHeight, screen.lines.slice(screen.first, screen.first + rows).join(NEWLINE));
          var pages = Math.max(1, Math.ceil(screen.lines.length / rows)), page = Math.min(pages, Math.floor(screen.first / rows) + 1);
          uiHint(pages > 1 ? HINTS.reader + " · " + page + " of " + pages : "");
        },
        event: function (event) {
          var rows = screen.rows(), last = Math.max(0, (Math.ceil(screen.lines.length / rows) - 1) * rows);
          if ((event === EVENT.NEXT || event === EVENT.TAP) && screen.first < last) { screen.first += rows; uiDraw(); }
          else if (event === EVENT.PREVIOUS && screen.first > 0) { screen.first -= rows; uiDraw(); }
          else if (event === EVENT.DOUBLE_TAP) uiBack(screen, options);
        }
      };
      if (options.text != null) screen.setText(options.text);
      return uiShow(screen);
    },

    progress: function (options) {
      var screen = {
        value: Math.max(0, Math.min(1, +options.value || 0)),
        message: String(options.message || ""),
        set: function (value, message) {
          screen.value = Math.max(0, Math.min(1, +value || 0));
          if (message !== undefined) screen.message = String(message);
          if (uiTop() === screen) uiDraw();
        },
        draw: function () {
          // The percentage is the readout; the message is its line of meaning.
          var top = uiTitle(options.title), width = canvas.width - 2 * UI.margin;
          sdk.text(UI.margin, top, width, UI.readoutHeight, UI.ink, FONTS.READOUT, ALIGN.LEFT, 0, Math.round(screen.value * 100) + "%");
          var y = top + UI.readoutHeight;
          sdk.text(UI.margin, y, width, UI.lineHeight, UI.dim, FONTS.SMALL, ALIGN.LEFT, 0, screen.message);
          y += UI.lineHeight + 6;
          sdk.fillRoundRect(UI.margin, y, width, UI.lineThickness, 1, UI.faint);
          var filled = Math.round(width * screen.value);
          if (filled > 0) sdk.fillRoundRect(UI.margin, y, filled, UI.lineThickness, 1, UI.ink);
        },
        event: function (event) { if (event === EVENT.DOUBLE_TAP && options.onBack) options.onBack(); },
        close: function () { uiClose(screen); }
      };
      return uiShow(screen);
    }
  };

  // ---- contract ----
  // Feature names an app can test for instead of assuming. A name is added
  // when a call is added and never removed within a major version.
  var FEATURES = ["canvas", "input", "wrapText", "store", "mic", "voice.dictate", "ai.ask", "tools", "compass", "buzz", "ui", "log", "device", "lifecycle", "notify", "attention", "openApp", "input.directional", "input.keys", "input.text", "motion", "location", "photo", "captions", "weather", "calendar", "notifications", "media", "translate", "openUrl", "scan", "files", "highlight", "sound", "companion", "even"];
  sdk.features = FEATURES.slice();
  sdk.supports = function (name) { return FEATURES.indexOf(String(name)) >= 0; };

  window.faceclawSdk = sdk;
})();
`;
