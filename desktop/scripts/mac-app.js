const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const { build, Platform } = require('electron-builder');
const { build: config } = require('../package.json');

async function main(server) {
  const url = new URL(server);
  if (!['ws:', 'wss:'].includes(url.protocol) || url.username || url.password) {
    throw new Error('Expected a WebSocket server URL without credentials.');
  }
  const projectDir = path.resolve(__dirname, '..');
  const output = path.join(projectDir, 'dist', 'local-mac');
  fs.mkdirSync(output, { recursive: true });
  const conf = path.join(output, 'server.conf');
  fs.writeFileSync(conf, `MAIA_REMOTE_SERVER=${url.href}\n`);
  await build({
    projectDir,
    targets: Platform.MAC.createTarget('dir'),
    config: {
      ...config,
      directories: { output },
      extraResources: [...config.extraResources, { from: conf, to: 'server.conf' }],
    },
  });
  const dir = process.arch === 'x64' ? 'mac' : `mac-${process.arch}`;
  const bundle = path.join(output, dir, `${config.productName}.app`);
  const resources = path.join(bundle, 'Contents', 'Resources');
  for (const file of ['client/index.html', 'server.conf', 'native/maia-input-helper']) {
    fs.accessSync(path.join(resources, file));
  }
  console.log(bundle);
  execFileSync('/usr/bin/open', [bundle]);
}

main(process.argv[2]).catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});
