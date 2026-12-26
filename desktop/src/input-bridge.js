const { spawn } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

function isWaylandSession() {
  return process.platform === 'linux' && (process.env.XDG_SESSION_TYPE === 'wayland' || Boolean(process.env.WAYLAND_DISPLAY));
}

function resolveHelperPath(resourcesPath) {
  const candidates = [];
  if (process.platform === 'win32') {
    const bin = 'maia-input-helper.exe';
    candidates.push(
      path.join(resourcesPath || '', 'native', bin),
      path.join(__dirname, '..', '..', 'native', 'bin', 'win32', bin),
      path.join(__dirname, '..', '..', 'native', 'bin', bin)
    );
  } else if (process.platform === 'linux') {
    const preferred = isWaylandSession() ? 'maia-input-helper-wayland' : 'maia-input-helper-x11';
    for (const bin of [preferred, 'maia-input-helper']) {
      candidates.push(
        path.join(resourcesPath || '', 'native', bin),
        path.join(__dirname, '..', '..', 'native', 'bin', 'linux', bin),
        path.join(__dirname, '..', '..', 'native', 'bin', bin)
      );
    }
  } else {
    const bin = 'maia-input-helper';
    candidates.push(
      path.join(resourcesPath || '', 'native', bin),
      path.join(__dirname, '..', '..', 'native', 'bin', process.platform, bin),
      path.join(__dirname, '..', '..', 'native', 'bin', bin)
    );
  }
  return candidates.find(p => fs.existsSync(p)) || null;
}

class NativeInputBridge {
  constructor(resourcesPath) {
    this.helperPath = resolveHelperPath(resourcesPath);
    this.proc = null;
  }

  ensureStarted() {
    if (this.proc || !this.helperPath) return Boolean(this.proc);
    this.proc = spawn(this.helperPath, [], {
      stdio: ['pipe', 'ignore', 'pipe'],
      windowsHide: true,
    });
    this.proc.stderr.on('data', chunk => {
      console.error('[input-helper]', chunk.toString().trim());
    });
    this.proc.on('exit', () => {
      this.proc = null;
    });
    return true;
  }

  writeCommand(line) {
    if (!this.ensureStarted()) return false;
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
      this.proc.kill();
      this.proc = null;
    }
  }
}

module.exports = { NativeInputBridge, resolveHelperPath };
