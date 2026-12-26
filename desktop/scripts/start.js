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

const child = spawn(electronPath, args, { stdio: 'inherit' });
child.on('exit', code => process.exit(code ?? 0));
