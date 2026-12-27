const { spawn } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const electronPath = require('electron');

const args = ['.'];
if (process.platform === 'linux') {
  const sandboxPath = path.join(path.dirname(electronPath), 'chrome-sandbox');
  let needsNoSandbox = true;
  try {
    const stat = fs.statSync(sandboxPath);
    if (stat.uid === 0 && (stat.mode & 0o4000) !== 0) {
      needsNoSandbox = false;
    }
  } catch {
    needsNoSandbox = true;
  }
  if (needsNoSandbox) {
    args.unshift('--no-sandbox');
  }
}

// IDE terminals may otherwise start Electron as a plain Node process.
const env = { ...process.env };
delete env.ELECTRON_RUN_AS_NODE;
const child = spawn(electronPath, args, { stdio: 'inherit', env });
child.on('exit', (code, signal) => {
  if (signal) console.error('[Maia Remote] Electron exited with', signal);
  process.exit(code ?? 1);
});
