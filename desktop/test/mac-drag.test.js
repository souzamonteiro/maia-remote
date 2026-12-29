const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const path = require('node:path');

test('Mac drag events follow the held button and reset on release or disconnect', () => {
  const events = [];
  const $ = new Proxy({
    CGDisplayBounds: () => ({origin: {x: 0, y: 0}, size: {width: 100, height: 100}}),
    CGMainDisplayID: () => 1,
    CGPointMake: (x, y) => [x, y],
    CGEventCreateMouseEvent: (_, ...args) => args,
    CGEventPost: (_, event) => events.push(event),
    CFRelease() {},
    NSFileHandle: {fileHandleWithStandardInput: {availableData: null}},
  }, {get: (target, key) => target[key] ?? key});
  const context = vm.createContext({ $, ObjC: {import() {}} });
  vm.runInContext(fs.readFileSync(path.join(__dirname, '../../bin/darwin/maia-input-helper.jxa'), 'utf8'), context);
  for (const [button, type, name] of [[0,'Left','Left'], [1,'Other','Center'], [2,'Right','Right']]) {
    context.processLine('D ' + button + ' 0.1 0.1');
    context.processLine('M 0.3 0.6');
    assert.deepEqual(events.at(-1), ['kCGEvent' + type + 'MouseDragged', [30,60], 'kCGMouseButton' + name]);
    context.processLine(button === 0 ? 'U 0 0.3 0.6' : 'R');
    assert.deepEqual(events.at(-1), ['kCGEvent' + type + 'MouseUp', [30,60], 'kCGMouseButton' + name]);
    context.processLine('M 0.5 0.5');
    assert.equal(events.at(-1)[0], 'kCGEventMouseMoved');
  }
});

test('release outside the video uses the last remote position only for held buttons', async t => {
  const { attachInputCapture } = await import('../../client/js/input-capture.js');
  global.window = new EventTarget();
  t.after(() => { delete global.window; });
  const video = Object.assign(new EventTarget(), {
    focus() {},
    getBoundingClientRect: () => ({width: 100, height: 100, left: 0, top: 0}),
  });
  const events = [];
  const capture = attachInputCapture(video, event => events.push(event));
  const mouse = (type, x) => Object.assign(new Event(type), {button: 0, clientX: x, clientY: 50});
  window.dispatchEvent(mouse('mouseup', 120));
  video.dispatchEvent(mouse('mousedown', 25));
  window.dispatchEvent(mouse('mouseup', 120));
  window.dispatchEvent(mouse('mouseup', 120));
  assert.deepEqual(events.map(e => e.kind), ['mouseDown', 'mouseUp']);
  assert.equal(events[1].x, 0.25);
  capture.dispose();
});
