const { spawn } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

function isWaylandSession() {
  return process.platform === 'linux' && (process.env.XDG_SESSION_TYPE === 'wayland' || Boolean(process.env.WAYLAND_DISPLAY));
}

function searchDirs(resourcesPath, platformDir) {
  return [
    resourcesPath ? path.join(resourcesPath, 'native') : null,
    path.join(__dirname, '..', '..', 'bin', platformDir),
    path.join(__dirname, '..', '..', 'native', 'bin', platformDir),
    path.join(__dirname, '..', '..', 'native', 'bin'),
  ].filter(Boolean);
}

/**
 * Resolves the native input helper invocation for the current OS.
 * Prefers prebuilt compiled binaries in bin/<os>/ (or packaged resources/native/),
 * and falls back to zero-compile OS-native helpers (.ps1 on Windows, .jxa on macOS).
 */
function resolveHelperLaunch(resourcesPath) {
  if (process.platform === 'win32') {
    const dirs = searchDirs(resourcesPath, 'win32');
    for (const dir of dirs) {
      const exe = path.join(dir, 'maia-input-helper.exe');
      if (fs.existsSync(exe)) {
        return { helperPath: exe, command: exe, args: [] };
      }
    }
    for (const dir of dirs) {
      const ps1 = path.join(dir, 'maia-input-helper.ps1');
      if (fs.existsSync(ps1)) {
        return {
          helperPath: ps1,
          command: 'powershell.exe',
          args: ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', ps1],
        };
      }
    }
    return null;
  }

  if (process.platform === 'linux') {
    const dirs = searchDirs(resourcesPath, 'linux');
    const names = isWaylandSession()
      ? ['maia-input-helper-wayland', 'maia-input-helper-x11', 'maia-input-helper']
      : ['maia-input-helper-x11', 'maia-input-helper'];
    for (const name of names) {
      for (const dir of dirs) {
        const bin = path.join(dir, name);
        if (fs.existsSync(bin)) {
          return { helperPath: bin, command: bin, args: [] };
        }
      }
    }
    return null;
  }

  if (process.platform === 'darwin') {
    const dirs = searchDirs(resourcesPath, 'darwin');
    for (const dir of dirs) {
      const bin = path.join(dir, 'maia-input-helper');
      if (fs.existsSync(bin)) {
        return { helperPath: bin, command: bin, args: [] };
      }
    }
    for (const dir of dirs) {
      const jxa = path.join(dir, 'maia-input-helper.jxa');
      if (fs.existsSync(jxa)) {
        return {
          helperPath: jxa,
          command: 'osascript',
          args: ['-l', 'JavaScript', jxa],
        };
      }
    }
    return null;
  }

  const dirs = searchDirs(resourcesPath, process.platform);
  for (const dir of dirs) {
    const bin = path.join(dir, 'maia-input-helper');
    if (fs.existsSync(bin)) {
      return { helperPath: bin, command: bin, args: [] };
    }
  }
  return null;
}

function resolveHelperPath(resourcesPath) {
  return resolveHelperLaunch(resourcesPath)?.helperPath || null;
}

class NativeInputBridge {
  constructor(resourcesPath) {
    this.launch = resolveHelperLaunch(resourcesPath);
    this.helperPath = this.launch ? this.launch.helperPath : null;
    this.proc = null;
  }

  ensureStarted() {
    if (this.proc || !this.launch) return Boolean(this.proc);
    console.log('[input-helper] Starting:', this.launch.helperPath);
    const proc = spawn(this.launch.command, this.launch.args, {
      stdio: ['pipe', 'ignore', 'pipe'],
      windowsHide: true,
    });
    this.proc = proc;
    const failed = err => {
      console.error('[input-helper]', err.message);
      if (this.proc === proc) {
        this.proc = null;
        proc.kill();
      }
    };
    proc.on('error', failed);
    proc.stdin.on('error', failed);
    proc.stderr.on('data', chunk => {
      console.error('[input-helper]', chunk.toString().trim());
    });
    proc.on('exit', (code, signal) => {
      console.error(`[input-helper] Exited (code=${code}, signal=${signal})`);
      if (this.proc === proc) this.proc = null;
    });
    return true;
  }

  writeCommand(line) {
    // A denied portal request must not reopen on every pointer event.
    if (this.proc && this.proc.stdin.writable) {
      this.proc.stdin.write(`${line}\n`);
      return true;
    }
    return false;
  }

  sendEvent(evt) {
    if (!evt || typeof evt !== 'object') return;
    switch (evt.kind) {
      case 'mouseMove':
        if (typeof evt.x === 'number' && typeof evt.y === 'number') {
          this.writeCommand(`M ${evt.x.toFixed(5)} ${evt.y.toFixed(5)}`);
        }
        break;
      case 'mouseDown':
        if (typeof evt.x === 'number' && typeof evt.y === 'number') {
          this.writeCommand(`D ${Number(evt.button) || 0} ${evt.x.toFixed(5)} ${evt.y.toFixed(5)}`);
        }
        break;
      case 'mouseUp':
        if (typeof evt.x === 'number' && typeof evt.y === 'number') {
          this.writeCommand(`U ${Number(evt.button) || 0} ${evt.x.toFixed(5)} ${evt.y.toFixed(5)}`);
        }
        break;
      case 'wheel':
        this.writeCommand(`W ${Math.trunc(evt.deltaX || 0)} ${Math.trunc(evt.deltaY || 0)}`);
        break;
      case 'keyDown':
        if (typeof evt.code === 'string') {
          this.writeCommand(`K ${evt.code} 1`);
        }
        break;
      case 'keyUp':
        if (typeof evt.code === 'string') {
          this.writeCommand(`K ${evt.code} 0`);
        }
        break;
      case 'releaseAll':
        this.releaseAllKeys();
        break;
      default:
        break;
    }
  }

  releaseAllKeys() {
    if (this.proc && this.proc.stdin.writable) {
      this.proc.stdin.write('R\n');
    }
  }

  dispose() {
    this.releaseAllKeys();
    if (this.proc) {
      const proc = this.proc;
      proc.stdin.end();
      // Give the helper time to release held keys. A portal prompt can block stdin.
      const timer = setTimeout(() => proc.kill(), 500);
      proc.once('exit', () => clearTimeout(timer));
      this.proc = null;
    }
  }
}

module.exports = { NativeInputBridge, resolveHelperPath, resolveHelperLaunch };
