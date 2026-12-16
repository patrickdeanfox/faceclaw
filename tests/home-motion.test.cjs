const test = require('node:test')
const assert = require('node:assert/strict')
const { loader } = require('./helpers/load-typescript.cjs')

/** The Home app's motion and looks, with a clock and timers that only move when told. */
function setup({ animated = true } = {}) {
  const clock = { now: 1000 }
  const timers = []
  let renders = 0
  const load = loader({
    Date: { now: () => clock.now },
    setInterval: fn => { const timer = { fn, on: true }; timers.push(timer); return timer },
    clearInterval: timer => { timer.on = false },
  }, {
    '../../ui/menu-animation-pref': { menuAnimationDurationMs: ms => animated ? ms : 0 },
    '../../graphics/icons': { renderSvgIcon: () => null },
  })
  const { HomeMotion, failedKey } = load('app/apps/home-assistant/ha-motion.ts')
  const motion = new HomeMotion(() => renders++)
  const { movingLook, shake } = load('app/apps/home-assistant/ha-look.ts')
  const { deviceLook, roomIcon } = load('app/apps/home-assistant/ha-icons.ts')
  const running = () => timers.filter(timer => timer.on).length
  return { clock, timers, running, motion, failedKey, movingLook, shake, deviceLook, roomIcon, renders: () => renders }
}
const device = (id, state, attributes, name = 'A') => ({ id, name, domain: id.split('.')[0], state, area: '', attributes })

test('a level is there at first, glides when it changes, and then the screen rests', () => {
  const x = setup()
  assert.equal(x.motion.glide('a', 10), 10)
  assert.equal(x.running(), 0)
  assert.equal(x.motion.glide('a', 90), 10)
  assert.equal(x.running(), 1)
  x.clock.now += 100
  const half = x.motion.glide('a', 90)
  assert.ok(half > 10 && half < 90)
  // Turned back on the way, it goes on from where it is.
  assert.equal(x.motion.glide('a', 10), half)
  x.clock.now += 5000
  assert.equal(x.motion.glide('a', 10), 10)
  x.timers[0].fn()
  assert.equal(x.running(), 0)
  assert.equal(x.renders(), 1)
})

test('a fan turns for a while after it is switched on or its page opens, and not for ever', () => {
  const x = setup()
  const fan = state => x.movingLook(device('fan.a', state), x.motion).turn
  assert.equal(fan('off'), 0)
  assert.equal(fan('on'), 0)
  x.clock.now += 100
  assert.ok(fan('on') > 0)
  x.clock.now += 60_000
  assert.equal(fan('on'), 0)
  x.clock.now += 100
  assert.equal(fan('on'), 0)
  x.motion.arrive()
  fan('on')
  x.clock.now += 100
  assert.ok(fan('on') > 0)
})

test('with animations off nothing moves and nothing is drawn again', () => {
  const x = setup({ animated: false })
  x.motion.glide('a', 10)
  assert.equal(x.motion.glide('a', 90), 90)
  x.movingLook(device('fan.a', 'on'), x.motion)
  x.movingLook(device('cover.a', 'opening'), x.motion)
  assert.equal(x.running(), 0)
})

test('a device that did not do it shakes its head once', () => {
  const x = setup()
  const lamp = device('light.a', 'off')
  assert.equal(x.shake(lamp, x.motion), 0)
  x.motion.mark(x.failedKey('light.a'))
  x.clock.now += 40
  assert.notEqual(x.shake(lamp, x.motion), 0)
  x.clock.now += 1000
  assert.equal(x.shake(lamp, x.motion), 0)
})

test('an icon shows how its device is', () => {
  const x = setup()
  const look = (...args) => x.deviceLook(device(...args))
  const dim = { supported_color_modes: ['brightness'], brightness: 128 }
  assert.equal(look('light.a', 'on', dim).fill, 0.5)
  assert.deepEqual([look('light.a', 'off', dim).lit, look('light.a', 'on', dim).lit], [false, true])
  assert.equal(look('light.a', 'on', dim, 'Desk lamp').icon, 'lamp-desk')
  assert.equal(look('cover.a', 'closed', { device_class: 'blind' }).icon, 'blinds-5')
  assert.equal(look('cover.a', 'open', { device_class: 'blind' }).icon, 'blinds-0')
  assert.equal(look('cover.a', 'closed', { device_class: 'garage' }).icon, 'garage-4')
  assert.deepEqual([look('lock.a', 'locked').icon, look('lock.a', 'unlocked').icon], ['lock', 'lock-open'])
  assert.equal(look('climate.a', 'heat', { hvac_action: 'heating' }).icon, 'flame')
  assert.equal(look('switch.a', 'on', {}, 'Coffee machine').icon, 'coffee')
})

test('rooms are known by their names', () => {
  const x = setup()
  const rooms = { 'Living room': 'sofa', 'Guest bedroom': 'bed-double', Bathroom: 'bath', Kitchen: 'cooking-pot', 'Back yard': 'trees', Garage: 'car', Upstairs: 'door-closed', Narnia: 'house' }
  for (const [name, icon] of Object.entries(rooms)) assert.equal(x.roomIcon(name), icon, name)
})
