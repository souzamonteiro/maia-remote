// Synthetic video only. No screen permissions or external connections.
const { app, BrowserWindow } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
app.setPath('userData', fs.mkdtempSync(path.join(os.tmpdir(), 'maia-display-')));
setTimeout(() => app.exit(1), 30000);
app.whenReady().then(async () => {
  const win = new BrowserWindow({ show: false, webPreferences: { backgroundThrottling: false } });
  await win.loadFile(path.join(__dirname, 'live-display.html'));
  console.log(await win.webContents.executeJavaScript('testDisplay()'));
  app.exit(0);
}).catch(error => { console.error(error); app.exit(1); });
