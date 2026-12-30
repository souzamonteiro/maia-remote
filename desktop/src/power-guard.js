const { spawn: defaultSpawn } = require('node:child_process');

/**
 * Prevents the host computer from sleeping while Maia Remote is running.
 * Uses Electron's cross-platform powerSaveBlocker (Windows SetThreadExecutionState,
 * macOS IOKit IOPMAssertion, Linux D-Bus ScreenSaver/SessionManager) plus
 * OS-native companion inhibitors on Linux (systemd-inhibit) and macOS (caffeinate)
 * so sleep is blocked even on Wayland or minimal desktop sessions.
 */
function createPowerGuard({
  powerSaveBlocker,
  spawn = defaultSpawn,
  platform = process.platform,
  pid = process.pid,
} = {}) {
  let blockerId = null;
  let inhibitorProc = null;
  let active = false;

  function spawnInhibitor() {
    if (inhibitorProc) return;
    let cmd = null;
    let args = [];
    if (platform === 'linux') {
      cmd = 'systemd-inhibit';
      args = [
        '--what=idle:sleep',
        '--who=Maia Remote',
        '--why=Maia Remote is running',
        '--mode=block',
        'cat',
      ];
    } else if (platform === 'darwin') {
      cmd = 'caffeinate';
      args = ['-di', '-w', String(pid)];
    } else {
      return;
    }

    try {
      const child = spawn(cmd, args, {
        stdio: ['pipe', 'ignore', 'ignore'],
        windowsHide: true,
      });
      inhibitorProc = child;
      child.on('error', () => {
        if (inhibitorProc === child) inhibitorProc = null;
      });
      child.on('exit', () => {
        if (inhibitorProc === child) inhibitorProc = null;
      });
    } catch {
      inhibitorProc = null;
    }
  }

  function start() {
    if (active) return true;
    active = true;
    if (powerSaveBlocker && typeof powerSaveBlocker.start === 'function') {
      try {
        blockerId = powerSaveBlocker.start('prevent-display-sleep');
      } catch {
        blockerId = null;
      }
    }
    spawnInhibitor();
    return true;
  }

  function stop() {
    if (!active) return;
    active = false;
    if (
      blockerId !== null &&
      powerSaveBlocker &&
      typeof powerSaveBlocker.stop === 'function'
    ) {
      try {
        if (!powerSaveBlocker.isStarted || powerSaveBlocker.isStarted(blockerId)) {
          powerSaveBlocker.stop(blockerId);
        }
      } catch {
        // Ignore teardown errors during shutdown
      }
    }
    blockerId = null;

    if (inhibitorProc) {
      const child = inhibitorProc;
      inhibitorProc = null;
      try {
        child.stdin?.end();
      } catch {
        // Ignore closed pipe
      }
      try {
        child.kill();
      } catch {
        // Already exited
      }
    }
  }

  function isActive() {
    return active;
  }

  return { start, stop, isActive };
}

module.exports = { createPowerGuard };
