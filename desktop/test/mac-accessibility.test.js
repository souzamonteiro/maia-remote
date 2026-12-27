const test = require('node:test');
const assert = require('node:assert/strict');
const { waitForAccessibility } = require('../src/mac-accessibility');

test('already trusted starts input immediately', () => {
  let started = false;
  const cancel = waitForAccessibility({ isTrustedAccessibilityClient: () => true }, () => { started = true; });
  assert.equal(started, true);
  assert.equal(cancel, null);
});

for (const disconnected of [false, true]) {
  test(disconnected ? 'disconnect cancels permission polling' : 'prompt once and start only after grant', t => {
    t.mock.timers.enable({ apis: ['setInterval'] });
    const prompts = [];
    let granted = false;
    let starts = 0;
    const cancel = waitForAccessibility({
      isTrustedAccessibilityClient(prompt) {
        prompts.push(prompt);
        return granted;
      },
    }, () => starts++);
    t.mock.timers.tick(1500);
    assert.equal(starts, 0);
    if (disconnected) cancel();
    granted = true;
    t.mock.timers.tick(3000);
    assert.equal(starts, disconnected ? 0 : 1);
    assert.deepEqual(prompts, disconnected ? [true, false] : [true, false, false]);
  });
}
