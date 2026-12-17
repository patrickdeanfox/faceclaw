# Faceclaw app SDK changes

The page-facing API (`window.faceclawSdk`). Within a major version, calls are added and never removed or changed in meaning. The frozen list is `tests/fixtures/sdk-v1-surface.json`.

## Version 1

Not yet released; the list below is what version 1 holds so far.

- Canvas: `start`, `run`, `setInterval`, `onEvent`, `onResize`, `begin`, `present`, `canvas`, and the drawing calls `line`, `fillRect`, `strokeRect`, `fillRoundRect`, `strokeRoundRect`, `fillCircle`, `strokeCircle`, `fillTriangle`, `text`, `bitmap4`, `bitmap1`.
- `wrapText`.
- Constants `EVENT`, `FONTS`, `ALIGN`, `LIMITS`.
- Phone services: `store`, `mic`, `voice.dictate`, `ai.ask`, `tools`, `compass`, `buzz`, `keepScreenOn`, `quit`.
- Errors and logs: uncaught errors show on the glasses; `console` output goes to the app's log.
- Ready-made screens: `ui.list`, `ui.reader`, `ui.confirm`, `ui.progress`, `ui.close`, `ui.closeAll`, `ui.active`, `ui.onIdle`, `ui.redraw`.
- Contract: `apiVersion`, `features`, `supports`.
- Lifecycle and device: `onLifecycle`, `device`, `onDevice`.
- Beyond the app: `notify`, `attention`, `openApp`, and a `card` in the manifest.
- More input: `EVENT.LEFT`, `EVENT.RIGHT`, `input.directional`, `input.onKey`, `input.onText`.
- Motion: `motion.start`, `motion.stop`, `motion.onSample`, `motion.onGesture`.
- Location: `location.get`, `location.watch`.
- Captions: `captions.start`, `captions.stop`, `captions.onLine`. Live text from Faceclaw's own speech engine, with a guess at who spoke.
- The phone's own data: `weather.get`, `calendar.upcoming`, `notifications.list`, `media.now`, `media.playPause`, `media.next`, `media.previous`. Read through the code Faceclaw's Weather, Calendar, Notifications and Music apps use. New manifest permissions: `calendar`, `notifications`, `media`; the weather goes with `location`.
- Things the phone does: `translate`, `openUrl`, `scan`, `files.save`, `files.pick`. Translation uses the Translate app's model and prompt; the scanner, the browser call and the file writer are the ones Faceclaw's own apps use. New manifest permission: `files`; `openUrl` goes with `network` and `scan` with `camera`.
- Sound: `sound.say` and `sound.MOODS` (the robot voice), `sound.signal` and `sound.SIGNALS` (short sounds with one meaning), `sound.guide` (beeps that follow a direction or a distance).
- Photo: `photo.pick`, `photo.fromRgba`.
- Halo, Faceclaw's look: `highlight` (a chosen row as Faceclaw's lists show it, dark on a bright pill), `FONTS.CAPTION` (14 px, labels and hint lines) and `FONTS.READOUT` (72 px, the one big value). The ready-made screens are drawn in this style: a small dim label, rows that fill when chosen, and a hint line naming the gestures.
- Companion: `companion`, the little creature the assistant shows, drawn in a mood.
- Even: `even.moves`, `even.do`. Ask the creature on the main screen for a move. `even.bring`, `even.away`, `even.point`, `even.pat`: for a box of the app's own screen.
