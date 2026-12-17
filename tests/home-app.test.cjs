const test = require('node:test')
const assert = require('node:assert/strict')
const { loader } = require('./helpers/load-typescript.cjs')

const flush = () => new Promise(resolve => setImmediate(resolve))
// Values built inside the loader's vm context have its own Object, so compare them as plain data.
const plain = value => JSON.parse(JSON.stringify(value))
const dev = (id, name, state, area = '') => ({ id, name, domain: id.split('.')[0], state, area })

class FakeMenuLayer {
  constructor(title, items, layout) {
    this.title = title
    this.layout = layout
    this.items = items
    this.selectedIndex = items.length ? 0 : null
    this.setCalls = []
  }
  setItems(items, selectedIndex) {
    this.setCalls.push(selectedIndex)
    this.items = items
    const want = selectedIndex ?? this.selectedIndex ?? 0
    this.selectedIndex = items.length ? Math.max(0, Math.min(want, items.length - 1)) : null
  }
  paint() { return 'painted' }
  async handleInput() {}
}

function fakeHomeAssistant() {
  const state = { devices: [], error: null, loaded: true, version: 1 }
  const ha = {
    refreshes: 0, watching: 0, services: [], serviceError: null, key: 'one', listeners: new Set(), said: [],
    snapshot: () => ({ ...state }),
    set(devices, error = null, loaded = true) { Object.assign(state, { devices, error, loaded, version: state.version + 1 }) },
    refresh: async () => { ha.refreshes++ },
    act: async (action, ids) => { ha.services.push({ action: plain(action), ids: plain(ids) }); return ha.serviceError },
    watch: () => { ha.watching++; return () => ha.watching-- },
    converse: async text => { ha.said.push(text); return { value: { text: 'Done that', failed: false }, error: null } },
    onChange(listener) { ha.listeners.add(listener); return () => ha.listeners.delete(listener) },
    configKey: () => ha.key,
  }
  return ha
}

function setup() {
  const ha = fakeHomeAssistant()
  const drawn = []
  const settingsOpened = []
  const modals = []
  const alerts = []
  const timers = []
  const cleared = []
  const delayed = []
  const settingListeners = new Set()
  const windows = []
  const signals = []
  let voice = 0
  const stack = {
    pushed: [], popped: 0, push(layer) { this.pushed.push(layer) }, pop() { this.popped++ },
    isAtBase() { return this.pushed.length === 0 }, topMatches(test) { return test(this.pushed.at(-1)) }, popIfTop() { return false },
    getBaseSize: () => ({ width: 560, height: 260, padding: { left: 8, right: 8, top: 8, bottom: 8 } }),
  }
  const font = { measureText: text => text.length * 6, lineHeight: 12 }
  const load = loader({
    setInterval: (fn, ms) => { timers.push({ fn, ms }); return timers.length },
    clearInterval: id => cleared.push(id),
    setTimeout: (fn, ms) => delayed.push({ fn, ms }),
    clearTimeout() {},
  }, {
    '../../graphics/ui-fonts': { getDefaultSmallFont: () => font },
    '../../graphics/textwrap': { truncateText: (_font, text, maxWidth) => text.slice(0, Math.max(0, Math.floor(maxWidth / 6))) },
    '../../ui/menu': {
      MenuLayer: FakeMenuLayer,
      drawToggleMenuItem: (_i, _f, _x, _y, _w, label, on, selected, key) => drawn.push({ kind: 'toggle', label, on, selected, key }),
      drawRightValueMenuItem: (_i, _f, _x, _y, _w, label, value) => drawn.push({ kind: 'value', label, value }),
      menuRowTextValue: () => 200,
      drawSubmenuIndicator: () => drawn.push({ kind: 'arrow' }),
      openModalMenu: (ctx, title, items, index) => modals.push({ ctx, title, items, index }),
    },
    '../../ui/metrics': { LIST_ROW_TEXT_INSET: 4 },
    '../../graphics/icons': { renderSvgIcon: () => null },
    '../../ui/signals': { playSignal: signal => signals.push(signal) },
    '../../ui/companion/companion': { Companion: class { feel() {} stop() {} paint() {} }, companionKept: () => false },
    './ha-settings': { openHomeSettings: ctx => settingsOpened.push(ctx) },
    '../../ui/dashboard-settings': {
      onAnySettingChanged: listener => { settingListeners.add(listener); return () => settingListeners.delete(listener) },
    },
    '../../ui/shell/in-process-window': {
      YieldAtRootLayer: class { constructor(layer) { this.layer = layer } },
      createInProcessWindow: options => {
        const created = { options, stack, renders: 0, requestRender() { created.renders++ } }
        windows.push(created)
        return created
      },
    },
    '../../ui/shell/shell': { shell: { showAlert: text => alerts.push(text), startVoiceInput: () => voice++ } },
    './ha-client': { homeAssistant: ha },
  })
  const api = load('app/apps/home-assistant/home-app.ts')
  const ctx = { stack, actions: {} }
  const options = {
    actions: {}, submitFrame() {}, setSurfaceVisible() {}, removeSurface() {}, reconfigureSurface() {},
    closed: 0, onClosed() { options.closed++ },
  }
  /** The root page, painted once so it has built its rows. */
  const root = () => {
    const created = api.createHomeAppWindow(options)
    const layer = created.options.baseLayer.layer
    layer.paint(ctx, () => null)
    return layer
  }
  const render = (item, selected = false) => {
    drawn.length = 0
    item.render({ image: { drawText: (_font, _x, _y, text) => drawn.push({ kind: 'text', text }) }, x: 0, y: 0, width: 300, height: 20, selected, disabled: false, text: item.label, ctx })
    return plain(drawn)
  }
  const labels = layer => layer.menu.items.map(item => item.label)
  return { ha, api, ctx, stack, options, root, render, labels, drawn, settingsOpened, modals, alerts, timers, cleared, delayed, settingListeners, windows, signals, voice: () => voice }
}

const HOME = [
  dev('light.couch', 'Couch', 'on', 'Living room'),
  dev('light.lamp', 'Lamp', 'on', 'Living room'),
  dev('switch.heater', 'Heater', 'off', 'Bedroom'),
  dev('scene.movie', 'Movie', 'unknown', 'Bedroom'),
  dev('switch.pump', 'Pump', 'on'),
]

test('the root page lists rooms, scenes and room-less devices', () => {
  const x = setup()
  x.ha.set(HOME)
  const layer = x.root()
  assert.deepEqual(plain(x.labels(layer)), ['Bedroom', 'Living room', 'Scenes', 'Other'])
  assert.equal(layer.menu.title, 'Home')
  assert.equal(layer.menu.layout.page, true)
})

test('a room row shows how many devices are on, and a submenu triangle', () => {
  const x = setup()
  x.ha.set(HOME)
  const items = x.root().menu.items
  assert.deepEqual(x.render(items[1]).filter(call => call.kind === 'text').map(call => call.text), ['Living room', '2 on'])
  assert.equal(x.render(items[1]).at(-1).kind, 'arrow')
  assert.deepEqual(x.render(items[0]).filter(call => call.kind === 'text').map(call => call.text), ['Bedroom'])
})

test('the root page says when it is loading, empty, or not set up', () => {
  const x = setup()
  x.ha.set([], null, false)
  let layer = x.root()
  assert.deepEqual(plain(x.labels(layer)), ['Loading...'])
  assert.equal(layer.menu.items[0].disabled, true)

  x.ha.set([], null, true)
  layer.paint(x.ctx, () => null)
  assert.deepEqual(plain(x.labels(layer)), ['No devices'])

  x.ha.set([], 'not-configured')
  layer.paint(x.ctx, () => null)
  assert.deepEqual(plain(x.labels(layer)), ['Set up Home Assistant'])
  layer.menu.items[0].onSelect(x.ctx)
  assert.deepEqual(x.settingsOpened, [x.ctx])
})

test('a failure shows as a last row that opens the settings, with the old list kept', () => {
  const x = setup()
  x.ha.set(HOME, 'unreachable')
  const layer = x.root()
  assert.deepEqual(plain(x.labels(layer)).slice(-2), ['Other', 'Cannot reach Home Assistant'])
  assert.notEqual(layer.menu.items.at(-1).disabled, true)
  layer.menu.items.at(-1).onSelect(x.ctx)
  assert.equal(x.settingsOpened.length, 1)
})

test('the highlight stays on the same room when the list changes', () => {
  const x = setup()
  x.ha.set(HOME)
  const layer = x.root()
  layer.menu.selectedIndex = 1
  x.ha.set([dev('light.a', 'A', 'on', 'Attic'), ...HOME])
  layer.paint(x.ctx, () => null)
  assert.deepEqual(plain(x.labels(layer)).slice(0, 3), ['Attic', 'Bedroom', 'Living room'])
  assert.equal(layer.menu.selectedIndex, 2)
  const builtRows = layer.menu.setCalls.length
  layer.paint(x.ctx, () => null)
  assert.equal(layer.menu.setCalls.length, builtRows)
})

test('a room opens a page of its devices, drawn by kind', () => {
  const x = setup()
  x.ha.set([
    ...HOME,
    dev('cover.blind', 'Blind', 'opening', 'Living room'),
    dev('lock.door', 'Door', 'locked', 'Living room'),
  ])
  const root = x.root()
  root.menu.items[1].onSelect(x.ctx)
  const page = x.stack.pushed[0]
  page.paint(x.ctx, () => null)
  assert.equal(page.menu.title, 'Living room')
  assert.deepEqual(plain(x.labels(page)), ['Blind', 'Couch', 'Door', 'Lamp'])
  assert.deepEqual(plain(x.render(page.menu.items[1], true)), [{ kind: 'toggle', label: 'Couch', on: true, selected: true }])
  assert.deepEqual(plain(x.render(page.menu.items[0])), [{ kind: 'value', label: 'Blind', value: 'Opening' }])
  assert.deepEqual(plain(x.render(page.menu.items[2])), [{ kind: 'value', label: 'Door', value: 'Locked' }])
})

test('a tap switches the device', async () => {
  const x = setup()
  x.ha.set(HOME)
  x.root().menu.items[1].onSelect(x.ctx)
  const page = x.stack.pushed[0]
  page.paint(x.ctx, () => null)
  page.menu.items[0].onSelect(x.ctx)
  await flush()
  assert.deepEqual(x.ha.services, [{ action: { domain: 'light', service: 'toggle', confirm: false }, ids: ['light.couch'] }])
  assert.deepEqual(x.alerts, [])
  assert.deepEqual(x.signals, [])
})

test('a failed action shows a short alert and sounds like no', async () => {
  const x = setup()
  x.ha.set(HOME)
  x.ha.serviceError = 'unreachable'
  x.root().menu.items[1].onSelect(x.ctx)
  const page = x.stack.pushed[0]
  page.paint(x.ctx, () => null)
  page.menu.items[0].onSelect(x.ctx)
  await flush()
  assert.deepEqual(x.alerts, ['Cannot reach Home Assistant'])
  assert.deepEqual(x.signals, ['no'])
})

test('a scene runs, and a device that is unavailable does nothing', async () => {
  const x = setup()
  x.ha.set([dev('scene.movie', 'Movie', '2026-01-01T00:00:00', 'Den'), dev('light.gone', 'Gone', 'unavailable', 'Den')])
  const root = x.root()
  assert.deepEqual(plain(x.labels(root)), ['Den', 'Scenes'])

  root.menu.items[0].onSelect(x.ctx)
  const den = x.stack.pushed[0]
  den.paint(x.ctx, () => null)
  assert.deepEqual(plain(x.labels(den)), ['Gone'])
  assert.equal(den.menu.items[0].disabled, true)
  den.menu.items[0].onSelect(x.ctx)

  root.menu.items[1].onSelect(x.ctx)
  const scenes = x.stack.pushed[1]
  scenes.paint(x.ctx, () => null)
  assert.deepEqual(plain(x.labels(scenes)), ['Movie'])
  scenes.menu.items[0].onSelect(x.ctx)
  await flush()
  assert.deepEqual(x.ha.services, [{ action: { domain: 'scene', service: 'turn_on', confirm: false }, ids: ['scene.movie'] }])
  assert.deepEqual(x.signals, ['yes'])
  assert.equal(x.render(scenes.menu.items[0]).at(-1).value, 'Done')
})

test('unlocking asks first and starts on Cancel; locking does not ask', async () => {
  const x = setup()
  x.ha.set([dev('lock.front', 'Front door', 'locked', 'Hall'), dev('lock.back', 'Back door', 'unlocked', 'Hall')])
  // The first row is what stands open.
  x.root().menu.items[1].onSelect(x.ctx)
  const page = x.stack.pushed[0]
  page.paint(x.ctx, () => null)
  assert.deepEqual(plain(x.labels(page)), ['Back door', 'Front door'])

  page.menu.items[0].onSelect(x.ctx)
  await flush()
  assert.deepEqual(x.ha.services, [{ action: { domain: 'lock', service: 'lock', confirm: false }, ids: ['lock.back'] }])
  assert.equal(x.modals.length, 0)

  page.menu.items[1].onSelect(x.ctx)
  assert.equal(x.modals.length, 1)
  assert.equal(x.modals[0].title, 'Front door')
  assert.deepEqual(plain(x.modals[0].items.map(item => item.label)), ['Unlock', 'Cancel'])
  assert.equal(x.modals[0].index, 1)
  assert.equal(x.ha.services.length, 1)

  x.modals[0].items[1].onSelect(x.ctx)
  await flush()
  assert.equal(x.stack.popped, 1)
  assert.equal(x.ha.services.length, 1)

  x.modals[0].items[0].onSelect(x.ctx)
  await flush()
  assert.equal(x.stack.popped, 2)
  assert.deepEqual(x.ha.services.at(-1), { action: { domain: 'lock', service: 'unlock', confirm: true }, ids: ['lock.front'] })
})

test('the window keeps the list up to date while in front with the display on, and not otherwise', () => {
  const x = setup()
  x.api.createHomeAppWindow(x.options)
  const { options } = x.windows[0]
  assert.equal(x.ha.watching, 1)
  options.onForegroundChanged(false)
  assert.equal(x.ha.watching, 0)
  options.onForegroundChanged(false)
  assert.equal(x.ha.watching, 0)
  options.onForegroundChanged(true)
  assert.equal(x.ha.watching, 1)
  options.setScreenOn(false)
  options.onForegroundChanged(true)
  assert.equal(x.ha.watching, 0)
  options.setScreenOn(true)
  assert.equal(x.ha.watching, 1)
})

test('the window repaints on new data and refreshes only when the URL or token changed', () => {
  const x = setup()
  x.api.createHomeAppWindow(x.options)
  const window = x.windows[0]
  const refreshes = x.ha.refreshes
  for (const listener of x.ha.listeners) listener()
  assert.equal(window.renders, 1)
  for (const listener of x.settingListeners) listener()
  assert.equal(x.ha.refreshes, refreshes)
  x.ha.key = 'two'
  for (const listener of x.settingListeners) listener()
  assert.equal(x.ha.refreshes, refreshes + 1)
  for (const listener of x.settingListeners) listener()
  assert.equal(x.ha.refreshes, refreshes + 1)
})

test('closing the window stops watching and listening', () => {
  const x = setup()
  x.api.createHomeAppWindow(x.options)
  x.windows[0].options.onClosed()
  assert.equal(x.ha.watching, 0)
  assert.equal(x.ha.listeners.size, 0)
  assert.equal(x.settingListeners.size, 0)
  assert.equal(x.options.closed, 1)
})

test('the context menu speaks to the house, refreshes and opens the settings', async () => {
  const x = setup()
  x.api.createHomeAppWindow(x.options)
  const items = x.windows[0].options.menuItems()
  assert.deepEqual(plain(items.map(item => item.label)), ['Say a command', 'Refresh', 'Settings'])
  items[0].onSelect(x.ctx)
  assert.equal(x.voice(), 1)
  const before = x.ha.refreshes
  await items[1].onSelect(x.ctx)
  assert.equal(x.stack.popped, 2)
  assert.equal(x.ha.refreshes, before + 1)
  items[2].onSelect(x.ctx)
  assert.equal(x.stack.popped, 3)
  assert.deepEqual(x.settingsOpened, [x.ctx])
})

const DIMMER = { ...dev('light.dim', 'Dimmer', 'on', 'Den'), attributes: { supported_color_modes: ['brightness'], brightness: 128 } }

test('in a room the context menu has the dial of the device under the highlight, and the lights of that room', async () => {
  const x = setup()
  x.ha.set([DIMMER, dev('light.plain', 'Plain', 'on', 'Den'), dev('light.far', 'Far', 'on', 'Attic')])
  x.api.createHomeAppWindow(x.options)
  const { baseLayer, menuItems } = x.windows[0].options
  baseLayer.layer.paint(x.ctx, () => null)
  baseLayer.layer.menu.items[1].onSelect(x.ctx)
  x.stack.pushed[0].paint(x.ctx, () => null)
  const items = menuItems()
  assert.deepEqual(plain(items.map(item => item.label)), ['Adjust', 'Lights off (2)', 'Say a command', 'Refresh', 'Settings'])
  await items[1].onSelect(x.ctx)
  assert.deepEqual(x.ha.services, [{ action: { domain: 'light', service: 'turn_off', confirm: false }, ids: ['light.dim', 'light.plain'] }])
  items[0].onSelect(x.ctx)
  assert.equal(x.stack.pushed.at(-1).heading, 'Dimmer')
})

test('the dial sends one command for several turns, and what is left of them when it closes', async () => {
  const x = setup()
  x.ha.set([DIMMER])
  x.root().menu.items[0].onSelect(x.ctx)
  x.stack.pushed[0].paint(x.ctx, () => null)
  x.stack.pushed[0].openDial(x.ctx, DIMMER, 'one')
  const dial = x.stack.pushed.at(-1)
  dial.handleInput({ type: 'scroll-up' }, x.ctx)
  dial.handleInput({ type: 'scroll-up' }, x.ctx)
  dial.handleInput({ type: 'scroll-down' }, x.ctx)
  assert.equal(x.ha.services.length, 0)
  x.delayed.at(-1).fn()
  await flush()
  assert.deepEqual(x.ha.services, [{ action: { domain: 'light', service: 'turn_on', confirm: false, data: { brightness_pct: 60 } }, ids: ['light.dim'] }])
  dial.handleInput({ type: 'scroll-up' }, x.ctx)
  dial.onRemoved()
  await flush()
  assert.deepEqual(x.ha.services[1].action.data, { brightness_pct: 70 })
  dial.onRemoved()
  assert.equal(x.ha.services.length, 2)
})

test('a thermostat opens its dial, and what is open is listed first', () => {
  const x = setup()
  const heating = { ...dev('climate.den', 'Heating', 'heat', 'Den'), attributes: { temperature: 21, current_temperature: 19.5, hvac_modes: ['off', 'heat'] } }
  const window = { ...dev('binary_sensor.w', 'Den window', 'on', 'Den'), attributes: { device_class: 'window' } }
  x.ha.set([heating, window])
  const root = x.root()
  assert.deepEqual(plain(x.labels(root)), ['Needs a look', 'Den'])
  root.menu.items[1].onSelect(x.ctx)
  const page = x.stack.pushed[0]
  page.paint(x.ctx, () => null)
  assert.deepEqual(plain(x.labels(page)), ['Heating', 'Den window'])
  assert.equal(page.menu.items[1].disabled, true)
  page.menu.items[0].onSelect(x.ctx)
  const dial = x.stack.pushed.at(-1)
  assert.equal(dial.heading, 'Heating')
  dial.handleInput({ type: 'click' }, x.ctx)
  assert.deepEqual(plain(x.modals[0].items.map(item => item.label)), ['Off', 'Heat'])
  assert.equal(x.modals[0].index, 1)
})

test('words typed or said into the app go to the house', async () => {
  const x = setup()
  x.api.createHomeAppWindow(x.options)
  x.windows[0].options.receiveTextInput(' turn off the lamp ')
  x.windows[0].options.receiveTextInput('  ')
  await flush()
  assert.deepEqual(x.ha.said, ['turn off the lamp'])
  assert.equal(x.stack.pushed.length, 1)
  assert.deepEqual(x.signals, ['yes'])
})

test('the window is named and iconed like the app', () => {
  const x = setup()
  x.api.createHomeAppWindow(x.options)
  const { appId, windowId, title, icon, closeable } = x.windows[0].options
  assert.deepEqual({ appId, windowId, title, icon, closeable }, { appId: 'home-assistant', windowId: 'home-assistant', title: 'Home', icon: 'house', closeable: true })
})

test('a pending unlock cannot act on another connection', async () => {
  const x = setup()
  x.ha.set([dev('lock.front', 'Front door', 'locked', 'Hall')])
  x.root().menu.items[0].onSelect(x.ctx)
  const page = x.stack.pushed[0]
  page.paint(x.ctx, () => null)
  page.menu.items[0].onSelect(x.ctx)
  x.ha.key = 'other'
  x.modals[0].items[0].onSelect(x.ctx)
  await flush()
  assert.equal(x.ha.services.length, 0)
  assert.match(x.alerts[0], /changed/)
})
