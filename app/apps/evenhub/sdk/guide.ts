/**
 * The app SDK written down for a language model: what the assistant is given
 * (tool sdk.get_guide, assistant/sdk-tools.ts) before it writes a one-file
 * app. It describes the page API in sdk/shim.ts and the file format in
 * sdk/single-file.ts; a test checks that every function the page script
 * offers is named here. The reference for people is sdk/README.md.
 */
export const SDK_GUIDE = `# Writing a Faceclaw glasses app

An app is ONE complete HTML file, also called a quip (a quick app). It runs in a web view on the phone and draws on the glasses through window.faceclawSdk. Return the whole file; never a fragment.

## File rules
- Start the head with: <script type="application/faceclaw-manifest+json">{ "title": "My App", "sdk": 1 }</script>
- title: 1 to 31 plain ASCII characters. Reusing a title replaces that app.
- At most 2 MB. No external scripts, styles, fonts or images: an app without a network permission cannot load anything from outside.
- Declare a permission only when the app needs it: "permissions": [{ "name": "location" }]. Installing such an app asks the user on the glasses to allow the list and waits up to 90 seconds; tell them to look, and if they say no, ask before trying again. Do not declare a "card" in an app you install yourself; the user installs those from Files.
- Plain JavaScript in a <script> at the end of the body. No modules, no build step.
- Never name a global variable top, name, status, parent, self, length, event, history or location: the browser owns those and the app breaks without an error. Pick specific names such as firstLine or appStatus.
- The body is the app's phone screen; keep it to a heading and a line of status.

## Canvas
- sdk.canvas is { width, height }, 576 x 452 unless resized. Read it; never hard-code it.
- Origin is the top left. Gray is 0 (off) to 15 (brightest). The display is additive: black is transparent, so a dark gray reads as nothing; see Look below for the three grays to use.

## Frame
sdk.begin(); ...drawing calls...; sdk.present();
Each frame replaces the last. Redraw only when something changed.
- sdk.line(x0, y0, x1, y1, width, gray)
- sdk.fillRect(x, y, w, h, gray)
- sdk.strokeRect(x, y, w, h, line, gray)
- sdk.fillRoundRect(x, y, w, h, radius, gray)
- sdk.strokeRoundRect(x, y, w, h, radius, line, gray)
- sdk.fillCircle(cx, cy, radius, gray)
- sdk.strokeCircle(cx, cy, radius, line, gray)
- sdk.fillTriangle(x0, y0, x1, y1, x2, y2, gray)
- sdk.text(x, y, w, h, gray, font, align, lineSpacing, text): clipped to its box; split lines yourself with "\\n"; lineSpacing 0 uses the font's own.
  font: sdk.FONTS.BODY (24 px), SMALL (18), LARGE (32), TITLE (40), CAPTION (14), READOUT (72). align: sdk.ALIGN.LEFT, CENTER, RIGHT.
- sdk.highlight(x, y, w, h, radius): the chosen row's look. Draw the row's text first, then this over it: everything in the box turns dark on a bright pill. radius defaults to h / 2.
- sdk.companion(x, y, size, mood): the little creature the assistant shows, in a size by size square (24 to 200; 64 reads well beside text). mood: "resting" (default) or one of sdk.sound.MOODS, such as "thinking" while an answer is awaited and "done" after. It moves only if you redraw: every 200 ms is enough, and it comes to rest 2 seconds after most moods.
- sdk.wrapText(text, font, width): a promise of the lines that fit that width in that font. Use it for any text you did not write yourself (answers, dictation), keep the lines, and draw a page of them joined with "\\n".
- sdk.bitmap4(x, y, w, h, bytes): 16 levels, rows of ceil(w / 2) bytes, left pixel in the high half, level 15 is see-through.
- sdk.bitmap1(x, y, w, h, bytes, gray): one colour, up to 64 x 64, rows of ceil(w / 8) bytes, highest bit first.
Limits per frame (sdk.LIMITS): 512 calls, 64 text calls of up to 2000 characters, 64 images totalling 131072 pixels. A call over a limit returns false and draws nothing.

## Look (Halo)
Every Faceclaw screen is drawn in one style, Halo; an app should look the same.
- Empty by default: no boxes or frames around content, no app title (Faceclaw's top row already names the app). Keep 20 px from the left edge.
- Three grays: 15 for the value and the chosen thing, 9 for labels, details and hints, 4 for lines and empty tracks.
- Answer first: lead with the one value that matters (2:10, 54°) in READOUT, a CAPTION label above it in 9, one SMALL line of meaning under it in 9.
- Lists: rows 36 tall and 3 apart, the label in SMALL at 15, a detail in CAPTION at 9 on the right; exactly one row is chosen, drawn with sdk.highlight. A current value is outlined: sdk.strokeRoundRect(x, y, w, 36, 18, 2, 15).
- One hint line at the bottom left in CAPTION at 9 naming what works here, joined with " · ": "Swipe to move · Tap to choose · Double tap to go back".
- A progress or time left is a 3 px line: a track in 4, the filled part in 15.
- The ready-made screens below already follow all of this; prefer them.

## Loop and input
sdk.run({
  init: function (canvas) {},        // once
  render: function (elapsedMs) {},   // every 40 ms by default
  event: function (event, source) {},
  stop: function () {}
});
- sdk.setInterval(ms): 20 to 60000, or 0 for no regular calls. Use 1000 for a clock, 0 for a screen that only changes on input.
- sdk.onEvent(fn) and sdk.onResize(fn) add listeners outside run(). sdk.start() readies the canvas without a loop.
- Events (sdk.EVENT): TAP 0, PREVIOUS 1 (scroll up), NEXT 2 (scroll down), DOUBLE_TAP 3, LONG_PRESS 9, HOLD_END 12.
- In lists and readers PREVIOUS moves up or back and NEXT moves down or forward.
- source is "ring", "left-arm", "right-arm", "watch", "assistant" or null.
- A watch, keyboard or mouse already sends these same events; write for the six above and every device works.
- sdk.input.directional(true): for games and grids only. Left and right then arrive as LEFT 13 and RIGHT 14 instead of DOUBLE_TAP and TAP; up and down stay PREVIOUS and NEXT. Only a watch or arrow keys can send them, so keep TAP and DOUBLE_TAP working.
- sdk.input.onKey(fn): not a promise. fn gets { key, code, down, repeat, text, shift, ctrl, alt, meta } from a paired keyboard; returns a function that stops it. While set, the keyboard no longer navigates the app, so use it only for typing or games and never as the only way to use the app.
- sdk.input.onText(fn): not a promise. fn(text, submit) gets text typed or spoken into the app from the phone or watch.

## Ready-made screens
Prefer these to drawing your own list or text page. A screen that is showing takes input and drawing until closed: previous and next move, tap chooses, double tap goes back. Your render and event callbacks pause meanwhile.
- sdk.ui.list({ title, items, selected, empty, onSelect(index, item), onBack }): items are strings or { label, detail }. Returns { setItems(items, selected), selected }.
- sdk.ui.reader({ title, text, loading, onBack }): any length of text, wrapped and paged for you. Returns { setText(text) }. Use it for answers from sdk.ai.ask.
- sdk.ui.confirm({ title, message, yes, no, defaultYes, onYes, onNo }): starts on No; double tap means No.
- sdk.ui.progress({ title, message, value }): value 0 to 1. Returns { set(value, message), close() }.
- sdk.ui.close() closes the top screen; sdk.ui.closeAll(); sdk.ui.active(); sdk.ui.redraw(); sdk.ui.onIdle(fn) runs when the last screen closes, which is where you redraw your own screen.
- sdk.supports(name) tells you whether this phone has a feature ("ui", "ai.ask", "mic", ...); sdk.features lists them.

## Phone services (all return promises unless noted)
- sdk.ai.ask(prompt, { system, maxTokens }): one answer from the wearer's own language model, as a string. The wearer is asked once per run to allow it. Prompt up to 8000 characters, system up to 2000, at most 1024 tokens back, 10 calls a minute. It can take seconds: show "Thinking..." first, and catch the rejection.
- sdk.voice.dictate(): opens voice input and resolves with what the wearer said.
- sdk.store.get(key) gives a string or null; sdk.store.set(key, value); sdk.store.remove(key). Small strings only; use JSON.stringify for objects. Never store secrets.
- sdk.tools([{ name, description, parameters, handler }]): not a promise. Actions the voice assistant can run in this app; parameters is a JSON Schema object, handler(args) returns a string.
- sdk.motion.start() turns on head tilt and rejects on phones without it (iPhone today), so always catch it and keep a tap that does the same thing. sdk.motion.onSample(fn) gives { x, y, z, pitch, roll } with pitch and roll in degrees; sdk.motion.onGesture(fn) gives "nod". There is no "shake": a level head turn cannot be seen. Call sdk.motion.stop() when done.
- sdk.location.get() gives { latitude, longitude, accuracy, speed, heading, time }; accuracy is meters, speed is meters per second, heading is degrees from north, and any of those three can be null. const stop = await sdk.location.watch(fn, { intervalMs }) gives a reading about every second until stop() is called. Both need { "name": "location" } in the manifest permissions and reject without it, so catch them.
- sdk.captions.start() and sdk.captions.stop() turn live captions on and off; sdk.captions.onLine(fn) gives { text, final, speaker, loudness, pauseAfter }. text is the whole phrase so far and replaces the last line until final is true. speaker is "wearer", "other" or null, a guess from loudness. Needs the g2-microphone permission; catch start(). Test sdk.supports("captions") first.
- The phone's own data, each a promise to catch, each needing its manifest permission. sdk.weather.get() gives { place, temperatureF, description, condition, humidityPercent, windSpeedMph, windDirection, daytime, forecast: [{ name, temperatureF, description, condition, precipitationPercent, daytime }] } and needs "location". sdk.calendar.upcoming({ max, days }) gives [{ title, startMs, endMs, allDay, location, calendar }], 10 over 7 days unless given, at most 50 over 14, and needs "calendar". sdk.notifications.list(max) gives [{ app, title, text, postedMs }], newest first, 20 unless given, at most 50, and needs "notifications". sdk.media.now() gives { available, app, state, title, artist, album, positionMs, durationMs }; sdk.media.playPause(), sdk.media.next() and sdk.media.previous() press the player's buttons; all four need "media". None of them pushes changes: read again on a timer or a tap. Test sdk.supports("weather") and the like first.
- Things the phone does, each a promise to catch. sdk.translate(text, { from }) puts up to 2000 characters into English with the wearer's model; it asks the wearer like sdk.ai.ask and shares its limit. sdk.openUrl(url) opens an http or https address in the phone's browser; it needs "network" in the manifest permissions, a host the whitelist allows, and waits 5 seconds between links. sdk.scan() has the wearer scan a QR code with the phone and gives its text; it needs "camera". sdk.files.save(name, text) writes a .txt, .md, .json or .csv file to the phone's Downloads under the app's title and gives its path; sdk.files.pick({ prompt }) asks the wearer for a text file and gives { name, text }; both need "files". For scan and pick, tell the wearer on the glasses to look at the phone.
- sdk.photo.pick({ width, height, prompt }) asks the wearer to choose a picture on the phone and resolves with { width, height, pixels, file }; draw it with sdk.bitmap4(x, y, photo.width, photo.height, photo.pixels). It needs { "name": "album" } in the manifest permissions, takes as long as the wearer takes, and rejects if they cancel, so catch it and tell the wearer on the glasses to look at the phone. sdk.photo.fromRgba(rgba, width, height) converts RGBA bytes the app already has.
- sdk.compass(fn): not a promise. fn gets { headingDegrees, ... }; returns a function that stops it.
- sdk.buzz([{ freq, ms }]): a short tone sequence on the glasses.
- sdk.sound.say(mood): a short robot sound. Moods (sdk.sound.MOODS): "listening", "thinking", "working", "done", "unsure", "error", "happy", "sad", "sleepy", "surprised". Prefer it to sdk.buzz for feedback, and use it sparingly.
- sdk.sound.signal(name): a short sound with one meaning that the wearer knows by heart. Names (sdk.sound.SIGNALS): "yes", "no", "attention" (look here), "needs-input" (you are asked something), "waiting" (something is still going on; quiet), "alert" (urgent). Use one only for what it means, and prefer it to sdk.sound.say when it fits.
- sdk.sound.guide(kind): not a promise. Beeps that follow a live reading; returns { set(reading), stop() }. Kind "bearing" takes how far the wearer faces from a target in degrees, minus when facing left of it: low beeps mean turn left, high ones turn right, silence means facing it. Kind "nearness" takes 0 (far) to 1 (here): faster and higher the nearer. Call set with every new reading, at least every 3 seconds or it falls silent; set(null) means no reading. One guide at a time. Example, staying north: const guide = sdk.sound.guide("bearing"); sdk.compass((c) => guide.set(c.magneticHeadingDegrees));
- Sounds are silent while the app is hidden or the microphone listens, and give way to alarms.
- sdk.keepScreenOn(true or false) and sdk.quit(): not promises.
- sdk.notify(text): a short notice over whatever is on the glasses, shown with the app's name. Up to 200 characters, at most one every 10 seconds. Use it for something the wearer must see now, not for status.
- sdk.attention(true or false): not a promise. A dot on the app's icon in the switcher: "something new here".
- sdk.openApp(title): opens another installed app made this way, by its manifest title; rejects if there is none.
- sdk.even.moves(): resolves with the names of the moves Even can do (Even is the creature on the glasses' main screen), or [] when it is not there, as on the phone. sdk.even.do(name): asks Even to do one; resolves true when the move was played to its end, false when Even is off, busy or not on screen. A name not in the list rejects. At most one a second. Do not wait on it for the app to work; it is a flourish. sdk.even.bring(box, { by, from }) and sdk.even.away(box, { by, to }): Even brings a box of the app's screen in or takes it out, box being { x, y, w, h } inside the canvas, by one of "hang", "pull", "push", "nibble", "helpers", from or to "top" or "right". sdk.even.point(box) and sdk.even.pat(box). Each resolves true when Even did it, false when it did not (Even off, on Calm, busy, or not there, as on the phone): draw or remove the box yourself at once either way, and let Even do it on top. They share the one a second.
- sdk.device(): resolves with { connected, worn, battery, charging }; worn and battery are null until known. sdk.onDevice(fn) calls fn with the same shape when it changes.
- sdk.onLifecycle(fn): not a promise. fn gets "visible", "hidden", "focused" or "blurred". Stop timers, the microphone and animation on "hidden" and start them again on "visible".
- sdk.mic.start(), sdk.mic.stop(), sdk.mic.onFrames(fn): 16 kHz mono frames as { samples: Int16Array, sampleOffset }. Needs the g2-microphone permission.
- An app can fetch only from hosts in its network permission: { "name": "network", "whitelist": ["api.example.com"] }. Without it there is no fetch to outside servers; use sdk.ai.ask for knowledge and text work.

## Check your work
After sdk.install_app, do not assume the app works. Call sdk.get_state: zero frames drawn, or an error showing, means it failed. Call sdk.screenshot to see the screen as text characters and check that text fits and nothing overlaps. Call sdk.send_input (tap, previous, next, double_tap, long_press, hold_end) and take another screenshot to check each action. Call sdk.read_log to read errors and anything the app printed; console.log, console.warn and console.error all go there, so print values you want to inspect. Fix what you find and install again under the same title. Tell the user which of these checks you ran.

An uncaught error replaces the app's screen with the error message until the app draws again.

## Style
- Glanceable: large text, few words, one idea per screen. Leave a margin of 16 or more.
- Show which item is selected with a brighter outline or a filled bar.
- Keep state in variables and draw from state in one draw() function.

## Example
<!doctype html>
<html><head><meta charset="utf-8">
<script type="application/faceclaw-manifest+json">{ "title": "Counter", "sdk": 1 }</script>
</head><body><h1>Counter</h1>
<script>
var sdk = window.faceclawSdk, count = 0;
function draw() {
  var c = sdk.canvas;
  sdk.begin();
  sdk.strokeRoundRect(16, 16, c.width - 32, c.height - 32, 20, 2, 8);
  sdk.text(16, c.height / 2 - 40, c.width - 32, 48, 15, sdk.FONTS.TITLE, sdk.ALIGN.CENTER, 0, String(count));
  sdk.text(16, c.height - 70, c.width - 32, 24, 7, sdk.FONTS.SMALL, sdk.ALIGN.CENTER, 0, "tap +1, double tap reset");
  sdk.present();
}
sdk.run({
  init: function () { sdk.setInterval(0); draw(); },
  event: function (event) {
    if (event === sdk.EVENT.TAP || event === sdk.EVENT.NEXT) count++;
    else if (event === sdk.EVENT.PREVIOUS) count = Math.max(0, count - 1);
    else if (event === sdk.EVENT.DOUBLE_TAP) count = 0;
    draw();
  }
});
</script></body></html>
`;
