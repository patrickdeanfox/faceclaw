const test = require('node:test')
const assert = require('node:assert/strict')
const { parseReportMap, reportHasKeys, reportHasPointer, reportHasTouch, reportTouch } = require('../.test-build/app/g2/keyboard/hid.js')
const { TouchInput, touchKey } = require('../.test-build/app/g2/keyboard/touch.js')

// The Report Map of a small Bluetooth remote ring ("R1", vendor 05d6 product 022c):
// a keyboard (1), a one-finger touchscreen (2), a mouse (3) and consumer keys (4).
const RING_MAP = Buffer.from(
  '05010906a101850175019508050719e029e715002501810275019508810195057501050819012905910295017503910195067508150025650507190029658100c0' +
  '050d0904a1018502050d0922a1029501750409511501250a8102094225017501950181027503810305017510550065000930150026ff07350081020931150026ff0735008102c0c0' +
  '05010902a10185030901a10005091901290315002501950375018102950175058103050109300931093816008026ff7f751095028106c0c0' +
  '050c0901a1018504a10009e909ea09e2098209b609cd3500453f15002501750195068102750195028101c0c0', 'hex')

/** A report 2 body: contact id 0, the tip switch, then X and Y (0..2047). */
const touchReport = (touching, x, y) => Uint8Array.from([touching ? 0x10 : 0, x & 255, x >> 8, y & 255, y >> 8])
const NONE = { touching: false, x: 0, y: 0 }

test('the ring: only its touchscreen report is a touch, and that report is neither keys nor a pointer', () => {
  const reports = parseReportMap(RING_MAP)
  assert.deepEqual([...reports.keys()].map(id => reportHasTouch(reports.get(id))), [false, true, false, false])
  assert.equal(reportHasKeys(reports.get(2)), false)
  assert.equal(reportHasPointer(reports.get(2)), false)
})

test('a touch report reads as a fraction of the surface, and a lift keeps the last place', () => {
  const report = parseReportMap(RING_MAP).get(2)
  const down = reportTouch(report, touchReport(true, 2047, 1024), NONE)
  assert.equal(down.touching, true)
  assert.equal(down.x, 1)
  assert.ok(Math.abs(down.y - 0.5) < 0.001)
  // Lifting with zeros for a place: where the finger was still counts.
  assert.deepEqual(reportTouch(report, touchReport(false, 0, 0), down), { ...down, touching: false })
})

test('a lift is a swipe past a tenth of the surface, otherwise a tap, low when below 0.65', () => {
  assert.equal(touchKey(0.3, 0.05, 0.5), 'TouchSwipeRight')
  assert.equal(touchKey(-0.3, 0.05, 0.5), 'TouchSwipeLeft')
  assert.equal(touchKey(0.02, 0.4, 0.9), 'TouchSwipeDown')
  assert.equal(touchKey(0.02, -0.4, 0.1), 'TouchSwipeUp')
  assert.equal(touchKey(0.01, 0.01, 0.5), 'TouchTap')
  assert.equal(touchKey(0.01, 0.01, 0.8), 'TouchTapLow')
})

test('one key per stroke, measured from where the finger came down', () => {
  const report = parseReportMap(RING_MAP).get(2)
  const out = []
  const input = new TouchInput({ pulse: key => out.push(key) })
  let last = NONE
  const feed = (touching, x, y) => { last = reportTouch(report, touchReport(touching, x, y), last); input.handle(last) }
  feed(true, 1024, 1500); feed(true, 1024, 1000); feed(true, 1024, 400); feed(false, 0, 0)
  feed(true, 1024, 1024); feed(false, 1024, 1024)
  feed(true, 1024, 1700); feed(false, 1024, 1700)
  assert.deepEqual(out, ['TouchSwipeUp', 'TouchTap', 'TouchTapLow'])
  // A lift with no touch before it, and a stroke cut off by the keyboard going away, say nothing.
  out.length = 0
  feed(false, 0, 0)
  feed(true, 100, 100); input.reset(); feed(false, 1900, 100)
  assert.deepEqual(out, [])
})
