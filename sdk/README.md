# Faceclaw app SDK

Write an app for the glasses as one HTML file. The page runs in Faceclaw on the phone; `window.faceclawSdk` draws on the glasses and delivers their gestures. The stock EvenHub SDK and the Faceclaw extensions (`evenhub-extensions/`) stay available in the same page.

Status: early. Drawing, input and the render loop work in tests; nothing here has run on glasses yet.

## The file

An app is one HTML page, at most 2 MB, with a manifest in a script tag:

```html
<script type="application/faceclaw-manifest+json">
  { "title": "Hello", "sdk": 1, "version": "1", "permissions": [] }
</script>
```

| Field | Rule |
|---|---|
| `title` | Required. 1 to 31 plain ASCII characters. The app's identity comes from it, so keep it the same to ship an update |
| `sdk` | The SDK version the app was written for. Optional; 1 today |
| `version` | Optional short string without spaces. Defaults to `1` |
| `permissions` | Optional. The same list an EvenHub `app.json` takes, for example `[{ "name": "network", "whitelist": ["api.example.com"] }]` or `[{ "name": "g2-microphone" }]` |

A card on the home board: add `"card": { "manifest": {...}, "layout": {...} }` to the manifest. The two objects are what an EvenHub package keeps in `widget/manifest.json` and `widget/layout.json`. The phone fills the card by fetching the address the card names, at most once a minute, with no app code running; that is also the only way an app's data refreshes while the app is closed. The assistant cannot install an app with a card.

To install: put the file on the phone, open it in the Files app and choose "Install app". It then appears in the launcher like any installed app. Installing a file with the same title replaces the app.

A page that does not declare the `network` permission is installed with a policy that stops it loading or sending anything outside itself. With a `whitelist`, only those hosts are reachable. This check has not yet been confirmed on a phone.

## Apps made by the assistant

Ask the assistant for an app ("make me an app that counts my laps"). You can also say "quip", short for quick app: "make me a quip that counts my laps". It has three tools:

| Tool | Does |
|---|---|
| `sdk.get_guide` | Returns the rules and API, written for a model (`app/apps/evenhub/sdk/guide.ts`) |
| `sdk.install_app` | Takes the full HTML, checks it, installs it and opens it. The same title replaces the app, which is how "change it so..." works |
| `sdk.list_apps` | Lists installed one-file apps |

When the assistant installs an app that declares permissions, the glasses show the same question the Files app shows, and the app is installed only if you choose Allow. No answer within 90 seconds counts as no. A changed version that asks for the same permissions does not ask again. This question has not yet been tried on a phone.

The assistant can also check its own work, and so can you through it:

| Tool | Does |
|---|---|
| `sdk.get_state` | Canvas size, frames drawn, and the error showing, if any |
| `sdk.screenshot` | The app's current screen as a picture made of text characters |
| `sdk.send_input` | A tap, scroll, double tap or hold, as if the wearer made it. The app sees the source `"assistant"` |
| `sdk.read_log` | What the app printed, errors it threw, skipped drawing calls and refused SDK calls (newest 200 lines) |
| `sdk.clear_log` | Empties that log |

A desktop agent connected through the assistant bridge sees the same tools.

## When an app breaks

An uncaught error, a rejected promise nobody handled, or an error thrown in `init`, `render` or `event` replaces the app's screen with the error message. Double tap closes the app. Drawing again clears the screen; the error stays in the log.

`console.log`, `console.warn` and `console.error` go to the app's log on the phone, at most 40 lines in any 10 seconds.

## Check an app before installing it

```sh
node scripts/validate-sdk-app.mjs my-app.html            # add --picture to see the last frame as text
```

It runs the phone's manifest and size checks, a syntax check of each script, a check for outside addresses the app has no permission to load, and a check for global names the browser owns (`top`, `name`, `status` and others). Then it runs the app against the real host code with no phone: start-up, one pass of the render loop, and one of each gesture. It fails if the app throws, never draws, or sends a drawing call that would be skipped.

A pass means the app starts and draws. It does not mean the app does what you wanted.

For editor help, `sdk/faceclaw-sdk.d.ts` holds the types of `window.faceclawSdk`.

## Simulator

Open `sdk/simulator/index.html` in a browser. It needs no web server and no network: the example apps and its fonts are built into the page. Pick an example on the left, or open your own `.html` file; Reload reads that file again, so an edit shows up at once. `index.html?app=hello.html` starts with an example loaded. Add `&in=faceclaw` to run it inside Faceclaw's own shell, or open `index.html?in=faceclaw` for the shell alone.

It is not a second implementation. The page holds the phone app's own code, compiled in at build time: the page-side SDK script, the host (limits, the error screen, logs, the model rate limit), the drawing code and the text layout (wrapping, kerning, line heights), with the same Roboto file the phone draws SDK text with. Only the platform edge is replaced.

| Part | In the simulator |
|---|---|
| Shapes, images, text positions and wrapping | The phone's code. Shapes and images are pixel-for-pixel the same |
| Glyph shapes | The browser draws Roboto in place of Android or iOS, so edges and weight can differ slightly. Kerning is the browser's |
| Display | 640x480, 16 levels, green on black, with the app window where the shell puts it. The colour and brightness are guesses; the shell's bar and app switcher are only marked |
| Input | Buttons for each gesture and source, watch swipes, this computer's keyboard as a paired keyboard, Space as a tap from the chosen device, typed text, a voice prompt |
| Motion | The Motion tab: sliders for pitch and roll, a nod, and a switch for a phone that refuses motion. While the app receives motion the arrow keys tilt the head 25 degrees: hold one to lean that way, let go to come back level. A switch there gives the arrows back to the paired keyboard |
| Glasses | Connected, worn, battery, charging, compass heading, display on or off, app in front or not |
| Location | The Location tab: a place you pick or type, its accuracy, a route from typed points or a GPX file played at a speed you set, and switches for the wearer saying no and for a phone with no position. An app without the `location` permission is refused, as on the phone. The route code is the same file the phone uses for Developer > Fake location |
| Photo | The app's question appears in the Phone screen tab; the picture comes from this computer's files. The shrinking and dithering are the page script's own, so they match the phone |
| Link | A delay you set in milliseconds; the newest frame wins. The real delay is unmeasured |
| Model | `sdk.ai.ask` returns the text in the Model box. The limits and the wearer's yes or no are real |
| Storage | Kept in this browser, per app title |
| Assistant | The app's log, its state, the text screenshot, and a button for each tool the app registered |
| Microphone | The Microphone tab feeds `sdk.mic` a test tone, a sound file, this computer's microphone or silence, at 16,000 samples a second. Audio stops while the app is hidden, as on the phone. An app without a microphone permission is refused. The size of each piece of audio is a guess |
| Captions | The Captions tab plays a typed conversation to `sdk.captions`, a word at a time, with the wearer's lines louder. The lines and the speaker guess come from the phone's own caption code. A switch stands in for a phone with no speech engine. No sound is involved |
| Faceclaw itself | "Faceclaw itself" in the side menu shows the phone app's own launcher, window frame, app switcher and all 29 built-in apps, compiled from the same files the phone runs. The input buttons drive it. "This app inside Faceclaw" runs the app you loaded in a real window there, through the phone's own session code, so permission questions, storage and the microphone rules are the phone's. The tabs feed both: Motion, Location, Microphone, Captions, Model and Glasses. The Phone data tab gives the phone its weather, calendar, a music player with a queue, and notifications. Faceclaw's own apps show them, a posted notification pops up and can be dismissed as on the phone, and an app reads them with `sdk.weather`, `sdk.calendar`, `sdk.notifications` and `sdk.media`, alone or inside Faceclaw. The same tab holds the QR code `sdk.scan` returns. `sdk.translate` gets the Model tab's answer, a link from `sdk.openUrl` is listed and not opened, and a file from `sdk.files.save` is listed, or kept in the page's memory inside Faceclaw. "Display on" and "App in front" sleep and wake the shell and move focus. An app that asks for dictation gets Faceclaw's voice dialog, which hears what the Captions tab plays, and the text box types into the window in front. Phone-only parts are replaced by stand-ins in `sdk/simulator/faceclaw/native/` and `platform.js`: settings and saved data stay in this browser, files live in memory until reload, icons and text are drawn by the browser, stock EvenHub text with no font named is laid out by the glasses' own measurements and inked in Roboto as on a phone whose fonts are not extracted yet (Chinese, Japanese and Korean show nothing), and an app that runs in a worker on the phone runs in the page. Not simulated: Bluetooth, the phone's compositor and its animations, stereo depth, recording, sound from the music player, album art, pictures and buttons on notifications, and live data for Health. The weather is credited to Open-Meteo on the glasses, but it is only what the tab says |
| Clock and network | The Clock and network tab sets the time the app sees (it keeps running from there), the phone's time zone and language, an offline switch and a delay on every request. They reach the app's `Date`, its date and number formatting, `navigator.language`, `navigator.onLine`, `fetch`, `XMLHttpRequest` and `WebSocket`. Limits: a date written as text without a zone, and `toString`, still use the computer's zone |
| Not simulated | Opening other apps, the home-board card, the network rule a one-file app runs under, and anything the firmware does |

An app's own requests leave from a sandboxed frame, so in the simulator they only reach servers that accept requests from any origin. On the phone the app's `network` permission decides instead.

`sdk/examples/probe.html` prints every event the SDK sends it, which makes it the quickest way to try a control here or a gesture on the glasses.

The page is built from `sdk/simulator/template.html`, `platform.js` and `sdk/simulator/faceclaw/`: after changing those, an example, or any file under `app/` that it compiles in, run `node scripts/build-sdk-simulator.mjs`. A test fails while the built page is stale.

## Examples

- `sdk/examples/hello.html`: drawing, input and a clock.
- `sdk/examples/where.html`: the phone's position, speed and heading, from `sdk.location`.
- `sdk/examples/bearing.html`: keeps the wearer on a heading by ear, from `sdk.compass` and `sdk.sound`.
- `sdk/examples/photo.html`: a picture chosen on the phone, shown on the glasses, from `sdk.photo`.
- `sdk/examples/listen.html`: a loudness bar from the glasses' microphone, from `sdk.mic`.
- `sdk/examples/captions.html`: live captions with a guess at who spoke, from `sdk.captions`.
- `sdk/examples/today.html`: four pages of the phone's own data: weather, calendar, notifications and the music player, from `sdk.weather`, `sdk.calendar`, `sdk.notifications` and `sdk.media`.
- `sdk/examples/scan.html`: scan a QR code with the phone, then put it into English, save it to a file or open it as a link, from `sdk.scan`, `sdk.translate`, `sdk.files` and `sdk.openUrl`.
- `sdk/examples/ask.html`: tap, speak a question, read the model's answer; swipes page through it. Uses dictation, the model call, text wrapping, storage and an assistant action.

## Try it without installing

1. Serve this folder from a computer on the same network: `python3 -m http.server 8000 --directory sdk/examples`.
2. In Faceclaw open Developer, choose "Load app from URL" and enter `http://<computer>:8000/hello.html`.

To check the simulator itself in a real browser, point two environment variables at a `playwright-core` package folder and a Chromium executable, then run the tests: `FACECLAW_PLAYWRIGHT=... FACECLAW_BROWSER=... npm test`. Five tests then open the page, run examples alone and inside Faceclaw's shell, tilt the head with the arrow keys, flip the display and focus switches, and open every built-in app. Without the variables they are skipped.

## The canvas

- `sdk.canvas` is `{ width, height }`: 576 x 452 in a normal window. Read it; do not assume it.
- Gray levels run from 0 (off) to 15 (brightest).
- Coordinates start at the top left. Drawing outside the canvas is clipped.

## A frame

```js
var sdk = window.faceclawSdk;
sdk.begin();
sdk.text(20, 12, 300, 22, 9, sdk.FONTS.CAPTION, sdk.ALIGN.LEFT, 0, "Now");
sdk.text(20, 34, 300, 84, 15, sdk.FONTS.READOUT, sdk.ALIGN.LEFT, 0, "54°");
sdk.present();
```

Everything drawn between `begin()` and `present()` replaces the previous frame. A frame equal to the last one is not sent.

| Call | Draws |
|---|---|
| `line(x0, y0, x1, y1, width, gray)` | A line |
| `fillRect(x, y, w, h, gray)` | A filled rectangle |
| `strokeRect(x, y, w, h, line, gray)` | A rectangle outline |
| `fillRoundRect(x, y, w, h, radius, gray)` | A filled rounded rectangle |
| `strokeRoundRect(x, y, w, h, radius, line, gray)` | A rounded outline |
| `fillCircle(cx, cy, radius, gray)` | A filled circle |
| `strokeCircle(cx, cy, radius, line, gray)` | A circle outline |
| `fillTriangle(x0, y0, x1, y1, x2, y2, gray)` | A filled triangle |
| `text(x, y, w, h, gray, font, align, lineSpacing, text)` | Text clipped to its box. Lines split at `\n`; nothing wraps by itself. `lineSpacing` 0 uses the font's own |
| `bitmap4(x, y, w, h, bytes)` | A 16-level image. Rows are `ceil(w / 2)` bytes, left pixel in the high half. Level 15 is see-through |
| `bitmap1(x, y, w, h, bytes, gray)` | A one-colour mask up to 64 x 64. Rows are `ceil(w / 8)` bytes, highest bit first |
| `highlight(x, y, w, h, radius)` | Halo's chosen row: what is drawn in the box turns dark on a bright pill. Draw the row first. `radius` defaults to `h / 2` |
| `companion(x, y, size, mood)` | The little creature the assistant shows, in a `size` by `size` square (24 to 200). `mood` is `"resting"` (the default) or one of `sdk.sound.MOODS`. It moves only while you redraw, in steps of 200 ms. It goes on moving while `thinking` and `working`, and comes to rest after 10 seconds of `listening` and 2 seconds of the others |

`sdk.wrapText(text, font, width)` returns a promise of the lines that fit `width` in that font (at most 400). Use it for text you did not write yourself.

Fonts: `sdk.FONTS.BODY` (24 px), `SMALL` (18), `LARGE` (32), `TITLE` (40), and Halo's `CAPTION` (14) and `READOUT` (72). Align: `sdk.ALIGN.LEFT`, `CENTER`, `RIGHT`.

Each drawing call returns `false` when it did not fit the frame's budget.

## The look (Halo)

Faceclaw draws every screen in one style, Halo, and an app should match it:

- Keep the middle empty: no boxes or frames around content, and no app title, since Faceclaw's top row already names the app. Keep 20 px from the left edge.
- Use three grays: 15 for the value and the chosen thing, 9 for labels, details and hints, 4 for lines and empty tracks.
- Lead with the answer: the one value that matters in `READOUT`, a `CAPTION` label above it, one `SMALL` line of meaning under it.
- Lists: rows 36 tall, the label in `SMALL` at 15, a detail in `CAPTION` at 9 on the right. Exactly one row is chosen, drawn with `highlight`; a current value is outlined.
- One hint line at the bottom left in `CAPTION` at 9, naming the gestures that work: "Swipe to move · Tap to choose · Double tap to go back".

The ready-made screens already follow all of this.

## Limits per frame

| Item | Limit |
|---|---|
| Drawing calls | 512 |
| Text calls | 64, each up to 2,000 characters |
| Image calls | 64, up to 131,072 pixels in total |

## The loop

```js
sdk.run({
  init: function (canvas) {},      // once, after the canvas is ready
  render: function (elapsedMs) {}, // every 40 ms unless changed
  event: function (event, source) {},
  stop: function () {}
});
sdk.setInterval(1000); // 20 to 60,000 ms; 0 stops the regular calls
```

Redraw when your state changes, not on every `render`.

## Input

| `sdk.EVENT` | Value | Gesture |
|---|---|---|
| `TAP` | 0 | Tap |
| `PREVIOUS` | 1 | Scroll up |
| `NEXT` | 2 | Scroll down |
| `DOUBLE_TAP` | 3 | Double tap |
| `LONG_PRESS` | 9 | Tap, then hold (this also opens the window's menu) |
| `HOLD_END` | 12 | Release after that hold |
| `LEFT` | 13 | Left, only after `sdk.input.directional(true)` |
| `RIGHT` | 14 | Right, only after `sdk.input.directional(true)` |

`source` is `"ring"`, `"left-arm"`, `"right-arm"`, `"watch"`, `"assistant"` or `null`. A ready-made screen that a key moved reports `"keyboard"`.

A watch, a keyboard and a mouse already work with no extra code: the phone turns their swipes, arrow keys, Enter, Escape, buttons and wheel into the gestures above. A keyboard's gestures arrive with the source `"ring"` or `"watch"`, so an app cannot tell them from the real thing. Three calls go further:

| Call | Does |
|---|---|
| `sdk.input.directional(on)` | Four-way input for games and grids. Up and down still arrive as `PREVIOUS` and `NEXT`; left and right arrive as `LEFT` and `RIGHT` instead of double tap and tap. Comes from a watch swipe or the arrow keys; the ring and the glasses have no left or right |
| `sdk.input.onKey(fn)` | Not a promise. Every key going down or up on a paired keyboard: `{ key, code, down, repeat, text, shift, ctrl, alt, meta }`. Mouse buttons and wheel arrive as keys named `MouseButton1`, `WheelUp` and so on. Returns a function that stops it |
| `sdk.input.onText(fn)` | Not a promise. `fn(text, submit)` for text typed or spoken into the app from the phone, the watch or the voice dialog. Returns a function that stops it |

While an app listens for keys, the keyboard stops navigating that app: arrows, Enter and Escape reach `onKey` and nothing else. Escape with Shift, Ctrl or Alt still goes back, and the wearer's own key bindings still win. Ready-made screens keep working with the arrow keys, Enter and Escape.

Game controllers and other rings are not supported.

A plain long press belongs to the shell and never reaches an app.

## Ready-made screens

`sdk.ui` gives every app the same list, text page, question and progress bar. A screen that is showing takes drawing and input until it is closed; your `render` and `event` callbacks pause. Previous and next move, tap chooses, double tap goes back.

| Call | Shows | Returns |
|---|---|---|
| `sdk.ui.list({ title, items, selected, empty, onSelect, onBack })` | Rows that scroll with the selection. An item is a string or `{ label, detail }` | `{ setItems(items, selected), selected }` |
| `sdk.ui.reader({ title, text, loading, onBack })` | Text of any length, wrapped and paged, with a page count | `{ setText(text) }` |
| `sdk.ui.confirm({ title, message, yes, no, defaultYes, onYes, onNo })` | A question with two buttons. Starts on No; double tap means No | |
| `sdk.ui.progress({ title, message, value })` | A bar; `value` runs from 0 to 1 | `{ set(value, message), close() }` |

`sdk.ui.close()` closes the top screen, `closeAll()` all of them, `active()` says whether one is showing, and `onIdle(fn)` runs when the last one closes: redraw your own screen there. Screens stack, so a reader opened from a list returns to the list.

There is no sliding highlight yet. Frames are painted on the phone, and the delay to the glasses has not been measured.

## Versions

`sdk.apiVersion` is 1. `sdk.supports("ui")` says whether this phone has a feature, and `sdk.features` lists them. Within version 1, calls are added and never removed or changed; `sdk/CHANGELOG.md` records each addition, and a test fails if a version 1 call disappears.

## Phone services

All return promises unless noted.

| Call | Does |
|---|---|
| `sdk.ai.ask(prompt, { system, maxTokens })` | One answer, as a string, from the model set in Settings > Assistant. The app never sees a key. The wearer is asked once per run to allow it. Limits: prompt 8,000 characters, system 2,000, 1,024 tokens back, 10 calls a minute |
| `sdk.voice.dictate()` | Opens voice input and resolves with the spoken text |
| `sdk.store.get(key)` / `set(key, value)` / `remove(key)` | Small strings kept per app on the phone. `get` gives `null` for a missing key. Not for secrets |
| `sdk.mic.start()` / `stop()` / `onFrames(fn)` | 16 kHz mono audio from the glasses as `{ samples: Int16Array, sampleOffset }`. Needs the `g2-microphone` permission |
| `sdk.captions.start()` / `stop()` | Live text of what is said near the glasses, from the speech engine Faceclaw's own Transcribe app uses: on the phone, or the provider chosen in Settings > Voice. No key reaches the app. Needs a microphone permission and rejects without it. While captions run, `sdk.mic` hears nothing. On iPhone, listening on the phone needs iOS 26 or later; before that the wearer picks a provider in Settings |
| `sdk.captions.onLine(fn)` | Not a promise. `{ text, final, speaker, loudness, pauseAfter }`. `text` is the whole phrase so far and replaces the line before until `final` is true. `speaker` is `"wearer"`, `"other"` or `null`: a guess from loudness alone, since the wearer's own voice is the loud one. It is `null` until a loud and a quiet phrase have both been heard, and always on a phone that reports no loudness, which today is an iPhone listening on the phone itself. The thresholds are first guesses, untuned on the glasses |
| `sdk.weather.get()` | The weather where the phone is, as Faceclaw's Weather app has it: `{ place, temperatureF, description, condition, humidityPercent, windSpeedMph, windDirection, daytime, updatedMs, forecast }`. Fetched again when older than 30 minutes. Needs the `location` permission; rejects without it, when the wearer has not allowed the position, or when the weather service cannot be reached |
| `sdk.calendar.upcoming({ max, days })` | Coming events from the phone's calendar, soonest first: `[{ title, startMs, endMs, allDay, location, calendar }]`. 10 over 7 days unless given, at most 50 over 14. Needs the `calendar` permission; rejects without it or when the phone refuses the calendar |
| `sdk.notifications.list(max)` | The phone's notifications, newest first: `[{ app, title, text, postedMs }]`. 20 unless given, at most 50. Apps the wearer keeps off the glasses are left out. Needs the `notifications` permission. On iPhone these are the ones the glasses relay, once "Share System Notifications" is on |
| `sdk.media.now()` | The phone's music player: `{ available, app, state, title, artist, album, positionMs, durationMs }`. Needs the `media` permission |
| `sdk.media.playPause()` / `next()` / `previous()` | Press the player's buttons. Needs the `media` permission |
| `sdk.translate(text, { from })` | Text in another language put into English by the wearer's own model, with the Translate app's prompt. Up to 2000 characters; `from` names the language and may be left out. The wearer is asked once per run, as for `sdk.ai.ask`, and the two share one limit of 10 calls a minute |
| `sdk.openUrl(url)` | Opens an `http` or `https` address in the phone's browser. Needs the `network` permission; with a whitelist, only its hosts. At most one every 5 seconds |
| `sdk.scan()` | The wearer scans a QR code with the phone's camera, in the scanner Faceclaw's Developer app uses; resolves with the code's text. Needs the `camera` permission. Rejects when the phone has no scanner or nothing was scanned |
| `sdk.files.save(name, text)` | Writes a text file to the phone's Downloads folder (on iPhone, Faceclaw's documents folder). The app's title goes before the name, so `notes.txt` from an app titled Scan is `Scan notes.txt`, and a file of that name is replaced. Plain names ending in `.txt`, `.md`, `.json` or `.csv`, up to 200,000 characters. Resolves with the path. Needs the `files` permission |
| `sdk.files.pick({ prompt })` | Asks the wearer, on the phone, for a text file; resolves with `{ name, text }`. Up to 200,000 bytes. Needs the `files` permission; rejects if they cancel |
| `sdk.tools(list)` | Not a promise. Actions the voice assistant can run in this app: `{ name, description, parameters, handler }` |
| `sdk.motion.start()` / `stop()` | Head tilt from the glasses' accelerometer. `start` rejects on a phone that cannot give motion to apps, which today includes iPhone, so catch it |
| `sdk.motion.onSample(fn)` | Not a promise. `{ x, y, z, pitch, roll }`: gravity in g, and smoothed pitch and roll in degrees (looking up and right ear down are positive) |
| `sdk.location.get()` | One reading of the phone's position: `{ latitude, longitude, accuracy, speed, heading, time }`. Accuracy is meters, speed is meters per second, heading is degrees clockwise from north; each of those three is `null` when the phone did not report it. Needs the `location` permission and rejects without it |
| `sdk.location.watch(fn, { intervalMs })` | A reading about every second (never faster than 200 ms). Resolves with a function that stops it. Rejects like `get` |
| `sdk.photo.pick({ width, height, prompt })` | Brings the app's page up on the phone with a "Choose a photo" button, and resolves with `{ width, height, pixels, file }` once the wearer picks one. `pixels` goes straight into `sdk.bitmap4`; `file` is the picture as chosen, for uploading. The picture is shrunk to fit the size given (the canvas if none) and one frame's image budget, then dithered to 15 grays. Needs the `album` permission. Rejects when the wearer cancels |
| `sdk.photo.fromRgba(rgba, width, height)` | Not a promise. The same conversion for RGBA bytes the app already has |
| `sdk.motion.onGesture(fn)` | Not a promise. `"nod"` when the head dips and comes back. The thresholds are first guesses, untuned on the glasses. No "shake": the glasses report tilt only, and a level head turn does not change tilt |
| `sdk.compass(fn)` | Not a promise. Heading updates; returns a function that stops them |
| `sdk.buzz(steps)` | A tone sequence on the glasses: `[{ freq, ms }]` |
| `sdk.sound.say(mood)` | A short robot sound, the ones Faceclaw's assistant makes: `sdk.sound.MOODS` lists them. Silent while the app is hidden or the microphone listens |
| `sdk.sound.signal(name)` | A short sound with one meaning, the same every time: `"yes"`, `"no"`, `"attention"`, `"needs-input"`, `"waiting"` (quiet) or `"alert"`, listed in `sdk.sound.SIGNALS`. The assistant and notifications use the same ones, so use each only for what it means. Silent while the app is hidden or the microphone listens |
| `sdk.sound.guide(kind)` | Not a promise. Beeps that follow a live reading; returns `{ set(reading), stop() }`. `"bearing"` takes the degrees the wearer faces off a target, minus when left of it: low beeps mean turn left, high ones turn right, silence means facing it. `"nearness"` takes 0 (far) to 1 (here): faster and higher the nearer. It falls silent 3 seconds after the last reading. One guide at a time |
| `sdk.keepScreenOn(on)`, `sdk.quit()` | Not promises |
| `sdk.notify(text)` | A short notice over whatever is on the glasses, with the app's name. Up to 200 characters, one every 10 seconds |
| `sdk.attention(on)` | Not a promise. A dot on the app's icon in the switcher |
| `sdk.openApp(title)` | Opens another installed one-file app by its title; rejects when there is none. It cannot open built-in apps |
| `sdk.even.moves()` / `sdk.even.do(name)` | Even is the creature on the main screen. `moves()` lists what it can do, and is empty when there is none (the phone has none). `do(name)` resolves `true` when the move was played to its end, `false` when Even is off, busy or not on screen, or when asked again within a second; it rejects for a name that is not in the list |
| `sdk.even.bring(box, { by, from })`, `sdk.even.away(box, { by, to })`, `sdk.even.point(box)`, `sdk.even.pat(box)` | Even does something with a box `{ x, y, w, h }` of the app's own screen: brings it in or takes it out (`by` is `"hang"`, `"pull"`, `"push"`, `"nibble"` or `"helpers"`, `from` and `to` are `"top"` or `"right"`), points at it or pats it. Show or remove the box yourself at once: these resolve `true` when Even did it and `false` when it did not (off, busy, no Even, as on the phone). They share the one a second of `do` |
| `sdk.device()` / `sdk.onDevice(fn)` | `{ connected, worn, battery, charging }` now, and on each change. `worn` and `battery` are `null` until known |
| `sdk.onLifecycle(fn)` | Not a promise. `"visible"`, `"hidden"`, `"focused"`, `"blurred"`. Stop timers, the microphone and animation on `"hidden"` |

Frames: only the newest frame is kept on the phone, so a slow link drops old frames instead of queueing them.

Fake location: on the phone, Developer > Fake location takes a line of text and gives it to every web app in place of the GPS. `51.5007, -0.1246` is a fixed place; several points split by `;` are a route walked at 1.4 meters a second; `speed 5;` in front changes that; the text of a GPX file works too. Empty turns it off. The app cannot tell a made-up position from a real one, and still needs the `location` permission. This has not been tried on a phone.

Network: use the page's own `fetch` and `WebSocket`, and declare the `network` permission with the hosts you call.

## Not built yet

Spoken commands for the visible screen, taking a new photo with the camera, and the phone's own microphone (`sdk.mic` is the glasses' microphone on both phones). See the plan for the order.
