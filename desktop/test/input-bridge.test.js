const test = require('node:test');
const assert = require('node:assert/strict');
const { once } = require('node:events');
const { NativeInputBridge } = require('../src/input-bridge');

function testBridge() {
  const bridge = new NativeInputBridge();
  bridge.launch = {
    command: process.execPath,
    args: ['-e', 'setTimeout(() => process.exit(1), 5000); process.stdin.on("end", () => process.exit(0)).resume()'],
    helperPath: 'test helper',
  };
  return bridge;
}

test('pointer events cannot open a portal before authorization or after exit', async () => {
  const bridge = testBridge();
  const move = { kind: 'mouseMove', x: 0.25, y: 0.5 };
  bridge.sendEvent(move);
  assert.equal(bridge.proc, null);
  bridge.ensureStarted();
  const exited = once(bridge.proc, 'exit');
  bridge.proc.stdin.end();
  await exited;
  bridge.sendEvent(move);
  assert.equal(bridge.proc, null);
});

test('an old helper exiting cannot disconnect a new session', async t => {
  const bridge = testBridge();
  t.after(() => bridge.dispose());
  bridge.ensureStarted();
  const exited = once(bridge.proc, 'exit');
  bridge.dispose();
  bridge.ensureStarted();
  const current = bridge.proc;
  await exited;
  assert.equal(bridge.proc, current);
  assert.equal(bridge.writeCommand('M 0.25 0.50'), true);
});
