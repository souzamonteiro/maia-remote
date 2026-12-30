// A local, synthetic WebRTC loop. No screen capture or input permissions.
const { app, BrowserWindow } = require('electron');
require('../src/playout')(app);
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
app.setPath('userData', fs.mkdtempSync(path.join(os.tmpdir(), 'maia-playback-')));
setTimeout(() => app.exit(1), 105000);
app.whenReady().then(async () => {
  const win = new BrowserWindow({width: 1120, height: 760, webPreferences: { backgroundThrottling: false }});
  await win.loadFile(path.join(__dirname, 'playback.html'));
  console.log('Runtime', process.versions.electron, process.versions.chrome);
  for (const codec of process.argv.includes('--auto-only') ? ['auto'] : ['auto', 'VP8', 'H264', 'VP9']) {
    console.log('Playback', JSON.stringify(await win.webContents.executeJavaScript('measure("' + codec + '")')));
  }
  app.exit(0);
}).catch(error => { console.error(error); app.exit(1); });
