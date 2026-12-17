const test = require('node:test')
const assert = require('node:assert/strict')
const ha = require('../.test-build/app/apps/home-assistant/ha-model.js')

const device = (id, name, state, area = '', attributes) => ({ id, name, domain: id.split('.')[0], state, area, ...(attributes ? { attributes } : {}) })

test('normalizes the server address', () => {
  assert.equal(ha.normalizeHaUrl('  https://ha.example.com/ \n'), 'https://ha.example.com')
  assert.equal(ha.normalizeHaUrl('ha.tailnet.ts.net'), 'https://ha.tailnet.ts.net')
  assert.equal(ha.normalizeHaUrl('http://homeassistant.local:8123//'), 'http://homeassistant.local:8123')
  assert.equal(ha.normalizeHaUrl(''), '')
  assert.equal(ha.normalizeHaUrl(undefined), '')
})

test('maps HTTP status to an error', () => {
  assert.equal(ha.errorFromStatus(200), null)
  assert.equal(ha.errorFromStatus(201), null)
  assert.equal(ha.errorFromStatus(401), 'unauthorized')
  assert.equal(ha.errorFromStatus(403), 'unauthorized')
  assert.equal(ha.errorFromStatus(404), 'server')
  assert.equal(ha.errorFromStatus(500), 'server')
})

test('the snapshot template asks for exactly the supported domains', () => {
  for (const domain of ha.HA_DOMAINS) assert.match(ha.HA_SNAPSHOT_TEMPLATE, new RegExp(`'${domain}'`))
  assert.match(ha.HA_SNAPSHOT_TEMPLATE, /area_name\(s\.entity_id\)/)
  assert.match(ha.HA_SNAPSHOT_TEMPLATE, /tojson/)
})

test('parses a snapshot and skips entries it cannot use', () => {
  const text = JSON.stringify([
    { id: 'light.couch', name: 'Couch', domain: 'light', state: 'on', area: ' Living room ' },
    { id: 'sun.sun', name: 'Sun', domain: 'sun', state: 'up', area: '' },
    { id: 'lock.front', domain: 'lock', state: 5 },
    null,
    'text',
    { domain: 'light' },
  ])
  assert.deepEqual(ha.parseSnapshot(text), [
    { id: 'light.couch', name: 'Couch', domain: 'light', state: 'on', area: 'Living room' },
    { id: 'lock.front', name: 'lock.front', domain: 'lock', state: 'unknown', area: '' },
  ])
})

test('rejects a snapshot that is not a list', () => {
  assert.equal(ha.parseSnapshot('not json'), null)
  assert.equal(ha.parseSnapshot('{"a":1}'), null)
  assert.deepEqual(ha.parseSnapshot(' [] \n'), [])
})

test('groups by room, with scenes and room-less devices apart', () => {
  const groups = ha.groupDevices([
    device('light.b', 'B lamp', 'off', 'Kitchen'),
    device('light.a', 'A lamp', 'on', 'Kitchen'),
    device('switch.fan', 'Fan', 'on', 'Bedroom'),
    device('scene.movie', 'Movie', 'unknown', 'Bedroom'),
    device('switch.pump', 'Pump', 'off'),
  ])
  assert.deepEqual(groups.rooms.map(room => room.name), ['Bedroom', 'Kitchen'])
  assert.deepEqual(groups.rooms[1].devices.map(item => item.name), ['A lamp', 'B lamp'])
  assert.deepEqual(groups.scenes.map(item => item.id), ['scene.movie'])
  assert.deepEqual(groups.other.map(item => item.id), ['switch.pump'])
})

test('counts only lights, switches and fans that are on', () => {
  assert.equal(ha.countOn([
    device('light.a', 'A', 'on'), device('light.b', 'B', 'off'), device('fan.c', 'C', 'on'),
    device('cover.d', 'D', 'on'), device('lock.e', 'E', 'unlocked'),
  ]), 2)
})

test('chooses how each row is drawn and labelled', () => {
  assert.equal(ha.rowKind(device('light.a', 'A', 'on')), 'toggle')
  assert.equal(ha.rowKind(device('fan.a', 'A', 'on')), 'toggle')
  assert.equal(ha.rowKind(device('cover.a', 'A', 'open')), 'value')
  assert.equal(ha.rowKind(device('lock.a', 'A', 'locked')), 'value')
  assert.equal(ha.rowKind(device('scene.a', 'A', 'unknown')), 'scene')
  assert.equal(ha.stateLabel(device('cover.a', 'A', 'opening')), 'Opening')
  assert.equal(ha.stateLabel(device('lock.a', 'A', 'jammed')), 'Jammed')
})

test('a tap toggles, runs a scene, or locks', () => {
  assert.deepEqual(ha.tapAction(device('light.a', 'A', 'off')), { domain: 'light', service: 'toggle', confirm: false })
  assert.deepEqual(ha.tapAction(device('cover.a', 'A', 'open')), { domain: 'cover', service: 'toggle', confirm: false })
  assert.deepEqual(ha.tapAction(device('scene.a', 'A', '2026-01-01T00:00:00')), { domain: 'scene', service: 'turn_on', confirm: false })
  assert.deepEqual(ha.tapAction(device('lock.a', 'A', 'unlocked')), { domain: 'lock', service: 'lock', confirm: false })
})

test('unlocking needs a confirmation, locking does not', () => {
  assert.deepEqual(ha.tapAction(device('lock.a', 'A', 'locked')), { domain: 'lock', service: 'unlock', confirm: true })
  for (const state of ['unlocked', 'locking', 'unlocking', 'jammed', 'open']) {
    assert.equal(ha.tapAction(device('lock.a', 'A', state)).confirm, false, state)
    assert.equal(ha.tapAction(device('lock.a', 'A', state)).service, 'lock', state)
  }
})

test('an unavailable device cannot be operated', () => {
  for (const state of ['unavailable', 'unknown']) {
    for (const id of ['light.a', 'cover.a', 'lock.a', 'climate.a']) assert.equal(ha.tapAction(device(id, 'A', state)), null)
  }
  // A scene that was never run is "unknown".
  assert.equal(ha.tapAction(device('scene.a', 'A', 'unknown')).service, 'turn_on')
  assert.equal(ha.tapAction(device('scene.a', 'A', 'unavailable')), null)
})

test('reads the assistant reply', () => {
  const reply = (type, speech) => JSON.stringify({ response: { response_type: type, speech: { plain: { speech } } } })
  assert.deepEqual(ha.parseConversationReply(reply('action_done', 'Turned off the light')), { text: 'Turned off the light', failed: false })
  assert.deepEqual(ha.parseConversationReply(reply('error', 'Sorry, I did not understand')), { text: 'Sorry, I did not understand', failed: true })
  assert.deepEqual(ha.parseConversationReply(reply('action_done', '')), { text: 'Done.', failed: false })
  assert.equal(ha.parseConversationReply('{}'), null)
  assert.equal(ha.parseConversationReply('nope'), null)
})

test('describes devices for the assistant, optionally for one room', () => {
  const devices = [
    device('light.a', 'Couch lamp', 'on', 'Living room'),
    device('cover.b', 'Blind', 'closed', 'Bedroom'),
    device('scene.c', 'Movie', 'unknown', 'Living room'),
    device('switch.d', 'Pump', 'off'),
  ]
  assert.equal(ha.describeDevices(devices),
    'Bedroom:\n- Blind (cover): closed\nLiving room:\n- Couch lamp (light): on\nScenes:\n- Movie (scene): unknown\nNo room:\n- Pump (switch): off')
  assert.equal(ha.describeDevices(devices, 'living ROOM'), 'Living room:\n- Couch lamp (light): on')
  assert.equal(ha.describeDevices(devices, 'garage'), 'No devices in that room. Rooms: Bedroom, Living room.')
  assert.equal(ha.describeDevices([]), 'No devices.')
})

test('caps the list it gives the assistant', () => {
  const many = Array.from({ length: ha.HA_LIST_MAX_DEVICES + 5 }, (_, i) => device(`light.l${i}`, `L${String(i).padStart(3, '0')}`, 'off', 'Big'))
  const lines = ha.describeDevices(many).split('\n')
  assert.equal(lines.length, 1 + ha.HA_LIST_MAX_DEVICES + 1)
  assert.match(lines.at(-1), /^\(5 more not shown/)
})

test('glance summary counts what is on and lists busy rooms first', () => {
  const glance = ha.summarizeHome([
    device('light.a', 'A', 'on', 'Den'),
    device('light.b', 'B', 'on', 'Kitchen'),
    device('switch.c', 'C', 'on', 'Kitchen'),
    device('light.d', 'D', 'off', 'Hall'),
    device('lock.e', 'E', 'locked', 'Den'),
    device('light.f', 'F', 'on'),
  ])
  assert.equal(glance.on, 4)
  assert.deepEqual(JSON.parse(JSON.stringify(glance.rooms)), [{ name: 'Kitchen', on: 2 }, { name: 'Den', on: 1 }])
})

const DIM = { supported_color_modes: ['brightness'] }

test('keeps only the attributes the screens use', () => {
  const [lamp] = ha.parseSnapshot(JSON.stringify([{ id: 'light.a', name: 'A', domain: 'light', state: 'on', area: '', attributes: { brightness: 51, icon: 'mdi:x' } }]))
  assert.deepEqual(lamp.attributes, { brightness: 51 })
  for (const name of ha.HA_ATTRIBUTES) assert.match(ha.HA_SNAPSHOT_TEMPLATE, new RegExp(`'${name}'`))
})

test('live changes replace what they name and nothing else', () => {
  const list = [device('light.a', 'A', 'on', '', { ...DIM, brightness: 10 }), device('light.b', 'B', 'off')]
  assert.equal(ha.applyChanges(list, [{ id: 'light.z', state: 'on' }]), list)
  assert.deepEqual(ha.applyChanges(list, [{ id: 'light.a', attributes: { brightness: 20 } }, { id: 'light.b', gone: true }]),
    [device('light.a', 'A', 'on', '', { ...DIM, brightness: 20 })])
})

test('a dial for what can be more or less, and none for what cannot', () => {
  const level = (...args) => ha.levelOf(device(...args))
  assert.equal(level('light.a', 'A', 'on', '', { ...DIM, brightness: 128 }).value, 50)
  assert.equal(level('light.a', 'A', 'off', '', DIM).value, 0)
  assert.equal(level('light.a', 'A', 'on', '', { supported_color_modes: ['onoff'] }), null)
  assert.equal(level('light.a', 'A', 'unavailable', '', DIM), null)
  assert.equal(level('switch.a', 'A', 'on'), null)
  assert.equal(level('cover.a', 'A', 'open', '', { supported_features: 3, current_position: 40 }), null)
  assert.equal(level('cover.a', 'A', 'open', '', { supported_features: 15, current_position: 40 }).value, 40)
  assert.equal(level('media_player.a', 'A', 'playing', '', { supported_features: 4, volume_level: 0.35 }).value, 35)
  assert.deepEqual(level('climate.a', 'A', 'heat', '', { temperature: 21, min_temp: 10, max_temp: 25, target_temp_step: 1 }),
    { value: 21, min: 10, max: 25, step: 1, unit: '°' })
})

test("a turn goes to the next of the dial's own steps and stops at its ends", () => {
  const percent = { value: 0, min: 0, max: 100, step: 10, unit: '%' }
  assert.equal(ha.stepLevel(percent, 60, 1), 70)
  assert.equal(ha.stepLevel(percent, 64, 1), 70)
  assert.equal(ha.stepLevel(percent, 64, -1), 60)
  assert.equal(ha.stepLevel(percent, 100, 1), 100)
  assert.equal(ha.stepLevel(percent, 0, -1), 0)
  const fan = { ...percent, step: 100 / 3 }
  assert.deepEqual([0, 33, 67].map(value => ha.stepLevel(fan, value, 1)), [33, 67, 100])
  assert.deepEqual([100, 66, 33].map(value => ha.stepLevel(fan, value, -1)), [67, 33, 0])
  assert.equal(ha.stepLevel({ value: 0, min: 7, max: 30, step: 0.5, unit: '°' }, 21.3, 1), 21.5)
})

test('a turn calls the service of its kind, and a light turned down to nothing is turned off', () => {
  const call = (id, value) => { const { domain, service, data } = ha.levelAction(device(id, 'A', 'on'), value); return [`${domain}.${service}`, data] }
  assert.deepEqual(call('light.a', 40), ['light.turn_on', { brightness_pct: 40 }])
  assert.deepEqual(call('light.a', 0), ['light.turn_off', undefined])
  assert.deepEqual(call('fan.a', 33), ['fan.set_percentage', { percentage: 33 }])
  assert.deepEqual(call('cover.a', 70), ['cover.set_cover_position', { position: 70 }])
  assert.deepEqual(call('media_player.a', 35), ['media_player.volume_set', { volume_level: 0.35 }])
  assert.deepEqual(call('climate.a', 21.5), ['climate.set_temperature', { temperature: 21.5 }])
  assert.equal(ha.levelAction(device('switch.a', 'A', 'on'), 1), null)
})

test('opening a garage asks first, closing it or opening a blind does not', () => {
  const tap = (state, kind) => ha.tapAction(device('cover.a', 'A', state, '', { device_class: kind }))
  assert.equal(tap('closed', 'garage').confirm, true)
  assert.equal(tap('open', 'garage').confirm, false)
  assert.equal(tap('closed', 'blind').confirm, false)
})

test('shows what an action will do before the server says so', () => {
  const after = (one, action) => ha.expectedAfter(one, { confirm: false, ...action })
  assert.equal(after(device('light.a', 'A', 'on'), { service: 'toggle' }).state, 'off')
  assert.equal(after(device('cover.a', 'A', 'closed'), { service: 'toggle' }).state, 'opening')
  assert.equal(after(device('lock.a', 'A', 'locked'), { service: 'unlock' }).state, 'unlocking')
  assert.equal(after(device('scene.a', 'A', 'unknown'), { service: 'turn_on' }), null)
  const dimmed = after(device('light.a', 'A', 'off', '', DIM), { service: 'turn_on', data: { brightness_pct: 40 } })
  assert.equal(ha.levelOf({ ...device('light.a', 'A', 'off'), ...dimmed }).value, 40)
})

test('says what stands open, the dangerous first', () => {
  const found = ha.concerns([
    device('lock.front', 'Front door', 'unlocked'), device('lock.back', 'Back door', 'locked'),
    device('binary_sensor.leak', 'Sink', 'on', '', { device_class: 'moisture' }),
    device('binary_sensor.window', 'Attic window', 'on', '', { device_class: 'window' }),
    device('binary_sensor.motion', 'Hall', 'on', '', { device_class: 'motion' }),
    device('cover.garage', 'Garage', 'open', '', { device_class: 'garage' }), device('cover.blind', 'Blind', 'open', '', { device_class: 'blind' }),
  ])
  assert.deepEqual(found.map(ha.concernText), ['Sink: leak', 'Attic window: open', 'Front door: unlocked', 'Garage: open'])
  assert.equal(found[0].kind, 'alert')
})

test('how warm it is: the thermostat, or the middle thermometer', () => {
  const read = (id, value) => device(`sensor.${id}`, id, value, 'Den', { device_class: 'temperature' })
  const fridge = read('fridge', '4'), den = read('den', '20.4'), hall = read('hall', '19.8'), dead = read('dead', 'unavailable')
  assert.equal(ha.warmth([fridge, den, hall, dead]), 19.8)
  assert.equal(ha.warmth([fridge, device('climate.a', 'A', 'heat', '', { current_temperature: 21 })]), 21)
  assert.equal(ha.warmth([device('light.a', 'A', 'on')]), null)
})

test('labels levels, sensors, heating and what plays', () => {
  const label = (...args) => ha.stateLabel(device(...args))
  assert.equal(label('cover.a', 'A', 'open', '', { current_position: 40 }), '40% open')
  assert.equal(label('cover.a', 'A', 'open', '', { current_position: 100 }), 'Open')
  assert.equal(label('binary_sensor.a', 'A', 'on', '', { device_class: 'door' }), 'Open')
  assert.equal(label('binary_sensor.a', 'A', 'off', '', { device_class: 'motion' }), 'Nobody')
  assert.equal(label('sensor.a', 'A', '20.46', '', { device_class: 'temperature' }), '20.5°')
  assert.equal(label('climate.a', 'A', 'heat', '', { current_temperature: 20, hvac_action: 'idle' }), '20° · Idle')
  assert.equal(label('media_player.a', 'A', 'playing', '', { media_title: 'First Light' }), 'First Light')
  assert.equal(label('light.a', 'A', 'unavailable'), 'Unavailable')
  assert.equal(ha.rowKind(device('light.a', 'A', 'unavailable')), 'value')
})

test('leaves out sensors in no room and players that are not there', () => {
  const groups = ha.groupDevices([
    device('sensor.phone', 'Phone', '30', '', { device_class: 'temperature' }), device('media_player.old', 'Old TV', 'unavailable', 'Den'),
    device('media_player.tv', 'TV', 'off', 'Den'), device('sensor.den', 'Den temperature', '20', 'Den', { device_class: 'temperature' }),
    device('script.night', 'Good night', 'off', 'Den'),
  ])
  assert.deepEqual(groups.rooms.map(room => room.devices.map(one => one.id)), [['media_player.tv', 'sensor.den']])
  assert.deepEqual(groups.scenes.map(one => one.id), ['script.night'])
  assert.deepEqual(groups.other, [])
})

test("a name on its room's page goes without the room", () => {
  assert.equal(ha.nameInRoom(device('light.a', 'Kitchen ceiling light', 'on', 'Kitchen')), 'Ceiling light')
  assert.equal(ha.nameInRoom(device('light.a', 'Kitchen', 'on', 'Kitchen')), 'Kitchen')
  assert.equal(ha.nameInRoom(device('light.a', 'Kitchenette', 'on', 'Kitchen')), 'Kitchenette')
})

test('the assistant hears levels and temperatures too', () => {
  assert.equal(ha.describeDevices([
    device('light.a', 'Lamp', 'on', 'Den', { ...DIM, brightness: 128 }), device('light.b', 'Spot', 'off', 'Den', DIM),
    device('climate.c', 'Heating', 'heat', 'Den', { temperature: 21.5, current_temperature: 20 }),
  ]), 'Den:\n- Heating (climate): 20° · Heat, set to 21.5°\n- Lamp (light): on, 50%\n- Spot (light): off')
})

test('the summary has the warmth and what stands open', () => {
  const glance = ha.summarizeHome([device('lock.a', 'Front door', 'unlocked', 'Hall'), device('climate.b', 'B', 'heat', 'Hall', { current_temperature: 20 })])
  assert.equal(glance.warmth, 20)
  assert.deepEqual(glance.concerns.map(one => one.device.id), ['lock.a'])
})
