const test = require('node:test');
const assert = require('node:assert/strict');
const EventEmitter = require('node:events');
const { createPowerGuard } = require('../src/power-guard');

function makeMockBlocker() {
  const started = new Set();
  let nextId = 1;
  return {
    started,
    start(type) {
      assert.equal(type, 'prevent-display-sleep');
      const id = nextId++;
      started.add(id);
      return id;
    },
    stop(id) {
      started.delete(id);
    },
    isStarted(id) {
      return started.has(id);
    },
  };
}

function makeMockSpawn() {
  const calls = [];
  const spawn = (cmd, args, opts) => {
    const child = new EventEmitter();
    child.killed = false;
    child.stdinEnded = false;
    child.stdin = { end: () => { child.stdinEnded = true; } };
    child.kill = () => { child.killed = true; };
    calls.push({ cmd, args, opts, child });
    return child;
  };
  return { calls, spawn };
}

test('power guard blocks display sleep and spawns systemd-inhibit on Linux', () => {
  const blocker = makeMockBlocker();
  const { calls, spawn } = makeMockSpawn();
  const guard = createPowerGuard({ powerSaveBlocker: blocker, spawn, platform: 'linux', pid: 1234 });

  guard.start();
  guard.start(); // idempotent
  assert.equal(guard.isActive(), true);
  assert.equal(blocker.started.size, 1);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].cmd, 'systemd-inhibit');
  assert(calls[0].args.includes('--what=idle:sleep'));

  guard.stop();
  assert.equal(guard.isActive(), false);
  assert.equal(blocker.started.size, 0);
  assert.equal(calls[0].child.stdinEnded, true);
  assert.equal(calls[0].child.killed, true);
});

test('power guard blocks display sleep and spawns caffeinate on macOS', () => {
  const blocker = makeMockBlocker();
  const { calls, spawn } = makeMockSpawn();
  const guard = createPowerGuard({ powerSaveBlocker: blocker, spawn, platform: 'darwin', pid: 5678 });

  guard.start();
  assert.equal(blocker.started.size, 1);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].cmd, 'caffeinate');
  assert.deepEqual(calls[0].args, ['-di', '-w', '5678']);

  guard.stop();
  assert.equal(blocker.started.size, 0);
  assert.equal(calls[0].child.killed, true);
});

test('power guard blocks display sleep on Windows without spawning extra child processes', () => {
  const blocker = makeMockBlocker();
  const { calls, spawn } = makeMockSpawn();
  const guard = createPowerGuard({ powerSaveBlocker: blocker, spawn, platform: 'win32', pid: 9999 });

  guard.start();
  assert.equal(blocker.started.size, 1);
  assert.equal(calls.length, 0);

  guard.stop();
  assert.equal(blocker.started.size, 0);
});
