const test = require('node:test');
const assert = require('node:assert/strict');
const { loader } = require('./helpers/load-typescript.cjs');
const { companionStub } = require('./helpers/companion-stub.cjs');
const graphics = require('../.test-build/app/graphics/image.js');

const CARD = { padding: 8 };
const FONT = { lineHeight: 19, measureText: (text) => text.length * 8, drawText() {} };

function board() {
  const env = { now: 1000, ringing: [], notifications: [], popUp: true, companion: companionStub(), listeners: new Set(), labels: [] };
  const subscribe = (listener) => { env.listeners.add(listener); return () => env.listeners.delete(listener); };
  const { CompanionWidget } = loader({ Date: { now: () => env.now } }, {
    '../../../graphics/image': graphics, '../../../graphics/textwrap': { truncateText: (_font, text) => text },
    '../../../native/notification-icons': { ALL_NOTIFICATIONS: 99, onAndroidNotificationsChanged: subscribe, readActiveNotifications: () => env.notifications },
    '../../../ui/companion/companion': env.companion,
    '../../../ui/dashboard-settings': { shouldPopUpNewNotification: () => env.popUp },
    '../../timer/timer-engine': { timerEngine: { onChange: subscribe, ringingItems: () => env.ringing } },
    '../../timer/timer-model': { timerDisplayName: (timer) => timer.label },
    '../glance-font': { glanceFont: { small: () => FONT } },
  })('app/apps/glanceboard/widgets/companion-widget.ts');
  const image = { width: 288, height: 144, drawText: (_font, _x, _y, text) => env.labels.push(text) };
  return Object.assign(env, {
    widget: new CompanionWidget(),
    look() { env.labels.length = 0; env.widget.paint(image, CARD); return [env.companion.moods.at(-1), env.labels.join()]; },
    post(title, more) { env.notifications.push({ title, appName: 'App', packageName: 'app', postTime: env.now, ...more }); },
  });
}

test('it sleeps until a message comes, and sleeps again once the wearer has looked', () => {
  const env = board();
  env.post('Old');
  env.now += 1000;
  env.widget.start(() => {});
  assert.deepEqual(env.look(), ['sleepy', '']);
  env.now += 1000;
  env.post('Anna');
  assert.deepEqual(env.look(), ['happy', 'Anna']);
  env.post('', {});
  assert.deepEqual(env.look(), ['happy', '2 new']);
  env.now += 1000;
  env.widget.stop();
  assert.equal(env.listeners.size, 0);
  env.widget.start(() => {});
  assert.deepEqual(env.look(), ['sleepy', '']);
});

test('a timer that rang goes before messages, until it is dismissed', () => {
  const env = board();
  env.widget.start(() => {});
  env.now += 1000;
  env.post('Anna');
  env.ringing = [{ kind: 'timer', timer: { label: 'Tea' } }];
  assert.deepEqual(env.look(), ['surprised', 'Tea']);
  env.ringing = [{ kind: 'alarm', alarm: { label: '' } }];
  assert.deepEqual(env.look(), ['surprised', 'Alarm']);
  env.ringing = [];
  assert.deepEqual(env.look(), ['happy', 'Anna']);
});

test('what the wearer keeps off the glasses does not wake it', () => {
  const env = board();
  env.widget.start(() => {});
  env.now += 1000;
  env.post('Syncing', { foregroundService: true });
  assert.deepEqual(env.look(), ['sleepy', '']);
  env.popUp = false;
  env.post('Anna');
  assert.deepEqual(env.look(), ['sleepy', '']);
});
