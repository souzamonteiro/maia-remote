const path = require('node:path');
const fs = require('node:fs');
const { app, BrowserWindow, clipboard, desktopCapturer, ipcMain, powerSaveBlocker, session, systemPreferences, Tray, Menu, nativeImage } = require('electron');
require('./playout')(app);
const { loadOrCreateIdentity, signChallenge } = require('./identity');
const { NativeInputBridge } = require('./input-bridge');
const { LocalAuditLogger } = require('./local-audit');
const { TrustedPeersStore } = require('./trusted-peers');
const { createPowerGuard } = require('./power-guard');
const { listDirectory, statReadableFile, readFileSlice } = require('./remote-files');

const isWayland =
  process.platform === 'linux' &&
  (process.env.XDG_SESSION_TYPE === 'wayland' || Boolean(process.env.WAYLAND_DISPLAY));

if (isWayland) {
  app.commandLine.appendSwitch('ozone-platform-hint', 'auto');
  app.commandLine.appendSwitch('enable-features', 'WaylandWindowDecorations,WebRTCPipeWireCapturer');
}

let mainWindow = null;
let tray = null;
let inputBridge = null;
let localAudit = null;
let trustedPeers = null;
let powerGuard = null;
const { waitForAccessibility } = require('./mac-accessibility');
let sessionActive = false;
let transferSession = null;
let transferRole = null;
let clipboardTimer;
let lastClipboardText;

function stopClipboardSync() {
  clearInterval(clipboardTimer);
  clipboardTimer = undefined;
  lastClipboardText = undefined;
}
let cancelPermissionCheck = null;

function stopControl() {
  stopClipboardSync();
  transferSession = null;
  transferRole = null;
  cancelPermissionCheck?.();
  cancelPermissionCheck = null;
  sessionActive = false;
  inputBridge?.dispose();
}

function resolveClientIndex() {
  const packaged = path.join(process.resourcesPath || '', 'client', 'index.html');
  if (fs.existsSync(packaged)) return packaged;
  return path.join(__dirname, '..', '..', 'client', 'index.html');
}

function getPermissionWarning() {
  if (process.platform === 'darwin') {
    const screenStatus = systemPreferences.getMediaAccessStatus?.('screen');
    const accessibilityOk = systemPreferences.isTrustedAccessibilityClient?.(false);
    const missing = [];
    if (screenStatus && screenStatus !== 'granted') missing.push('Screen Recording');
    if (accessibilityOk === false) missing.push('Accessibility (for mouse/keyboard control)');
    if (missing.length) {
      return `macOS permissions required: ${missing.join(' and ')}. Enable them in System Settings > Privacy & Security.`;
    }
  }
  if (!inputBridge?.helperPath) {
    const expected = process.platform === 'linux' && (process.env.XDG_SESSION_TYPE === 'wayland' || process.env.WAYLAND_DISPLAY)
      ? 'maia-input-helper-wayland'
      : 'maia-input-helper';
    return `Native input helper (${expected}) not found. Screen sharing works, but remote mouse/keyboard control is disabled until it is built.`;
  }
  return null;
}

function resolveServerUrl() {
  if (process.env.MAIA_REMOTE_SERVER) return process.env.MAIA_REMOTE_SERVER;
  for (let i = 1; i < process.argv.length; i += 1) {
    const arg = process.argv[i];
    if (arg.startsWith('--server=')) return arg.slice('--server='.length).trim();
    if (arg === '--server' && process.argv[i + 1]) return process.argv[i + 1].trim();
  }
  const candidates = [
    path.join(app.getPath('userData'), 'server.conf'),
    path.join(process.resourcesPath || '', 'server.conf'),
    path.join(__dirname, '..', '..', 'bin', 'server.conf'),
  ];
  for (const confPath of candidates) {
    try {
      if (!fs.existsSync(confPath)) continue;
      const lines = fs.readFileSync(confPath, 'utf8').split(/\r?\n/);
      for (const raw of lines) {
        const line = raw.trim();
        if (!line || line.startsWith('#') || !line.includes('=')) continue;
        const idx = line.indexOf('=');
        const key = line.slice(0, idx).trim();
        const val = line.slice(idx + 1).trim().replace(/^["']|["']$/g, '');
        if (key === 'MAIA_REMOTE_SERVER' && val) return val;
      }
    } catch {
      // Ignore unreadable config file
    }
  }
  return app.isPackaged ? 'wss://remote.maiaplatform.org/ws' : null;
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1120,
    height: 760,
    minWidth: 800,
    minHeight: 560,
    title: 'Maia Remote',
    icon: path.join(path.dirname(resolveClientIndex()), 'images', 'window.png'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
  });

  const serverUrl = resolveServerUrl();
  const indexPath = resolveClientIndex();
  mainWindow.loadFile(indexPath, serverUrl ? { query: { server: serverUrl } } : undefined);

  mainWindow.webContents.on('render-process-gone', stopControl);
  mainWindow.on('closed', () => {
    stopControl();
    mainWindow = null;
  });
}

function createTray() {
  const icon = nativeImage.createFromPath(path.join(path.dirname(resolveClientIndex()), 'images', 'tray.png'))
    .resize({ width: process.platform === 'darwin' ? 18 : 24 });
  tray = new Tray(icon);
  tray.setToolTip('Maia Remote');
  const menu = Menu.buildFromTemplate([
    {
      label: 'Open Maia Remote',
      click: () => {
        if (mainWindow) {
          mainWindow.show();
          mainWindow.focus();
        } else {
          createWindow();
        }
      },
    },
    { type: 'separator' },
    {
      label: 'Quit',
      click: () => app.quit(),
    },
  ]);
  tray.setContextMenu(menu);
  tray.on('double-click', () => {
    if (mainWindow) {
      mainWindow.show();
      mainWindow.focus();
    }
  });
}

app.whenReady().then(() => {
  powerGuard = createPowerGuard({ powerSaveBlocker });
  powerGuard.start();
  inputBridge = new NativeInputBridge(process.resourcesPath);
  localAudit = new LocalAuditLogger(app.getPath('userData'));
  trustedPeers = new TrustedPeersStore(app.getPath('userData'));

  if (!isWayland) session.defaultSession.setDisplayMediaRequestHandler(
    async (_request, callback) => {
      try {
        const sources = await desktopCapturer.getSources({ types: ['screen'] });
        if (sources.length) {
          callback({ video: sources[0] });
        } else {
          callback({});
        }
      } catch {
        callback({});
      }
    },
    { useSystemPicker: true }
  );

  ipcMain.handle('maia:get-identity', () => loadOrCreateIdentity(app.getPath('userData')));
  ipcMain.handle('maia:sign-challenge', (_event, nonce) => signChallenge(app.getPath('userData'), nonce));

  ipcMain.handle('maia:get-platform-info', () => ({
    platform: process.platform,
    arch: process.arch,
    isWayland,
    hasNativeHelper: Boolean(inputBridge?.helperPath),
    permissionWarning: getPermissionWarning(),
  }));

  ipcMain.handle('maia:get-screen-sources', async () => {
    // On Wayland, screen selection is handled by the OS portal when getDisplayMedia()
    // is invoked for an accepted session. Calling desktopCapturer.getSources() eagerly
    // at startup triggers PipeWire thread-loop assertions and unwanted portal prompts.
    if (isWayland) return [];
    try {
      const sources = await desktopCapturer.getSources({
        types: ['screen'],
        thumbnailSize: { width: 320, height: 180 },
      });
      return sources.map(s => ({ id: s.id, name: s.name }));
    } catch (err) {
      console.error('[desktopCapturer] Failed to list screen sources:', err.message);
      return [];
    }
  });

  ipcMain.on('maia:input-event', (_event, evt) => {
    if (sessionActive) {
      inputBridge?.sendEvent(evt);
    }
  });

  ipcMain.on('maia:release-all-keys', () => {
    inputBridge?.releaseAllKeys();
  });

  ipcMain.on('maia:viewer-active', (event, active) => {
    if (process.platform === 'darwin' && event.senderFrame === mainWindow?.webContents.mainFrame) {
      event.sender.setBackgroundThrottling(!active);
    }
  });

  ipcMain.on('maia:set-session-active', (event, active, sharing) => {
    if (event.sender !== mainWindow?.webContents) return;
    stopControl();
    if (process.platform === 'linux') event.sender.setBackgroundThrottling(!sharing);
    if (!active) return;
    const start = () => {
      cancelPermissionCheck = null;
      sessionActive = Boolean(inputBridge?.ensureStarted());
    };
    if (process.platform !== 'darwin') return start();
    cancelPermissionCheck = waitForAccessibility(systemPreferences, () => {
      start();
      event.sender.send('maia:accessibility-pending', false);
    });
    if (cancelPermissionCheck) {
      console.warn('[Maia Remote] Waiting for macOS Accessibility permission');
      event.sender.send('maia:accessibility-pending', true);
    }
  });

  ipcMain.on('maia:transfer-session', (event, id, role) => {
    if (event.senderFrame !== mainWindow?.webContents.mainFrame) return;
    stopClipboardSync();
    transferSession = typeof id === 'string' && id ? id : null;
    transferRole = transferSession && (role === 'host' || role === 'controller') ? role : null;
  });

  ipcMain.handle('maia:list-remote-dir', (event, id, dirPath) => {
    if (event.senderFrame !== mainWindow?.webContents.mainFrame || !transferSession ||
        id !== transferSession || transferRole !== 'host') {
      throw new Error('Remote file access unavailable');
    }
    return listDirectory(dirPath);
  });

  ipcMain.handle('maia:stat-remote-file', (event, id, filePath) => {
    if (event.senderFrame !== mainWindow?.webContents.mainFrame || !transferSession ||
        id !== transferSession || transferRole !== 'host') {
      throw new Error('Remote file access unavailable');
    }
    return statReadableFile(filePath);
  });

  ipcMain.handle('maia:read-remote-file-chunk', async (event, id, filePath, offset, length) => {
    if (event.senderFrame !== mainWindow?.webContents.mainFrame || !transferSession ||
        id !== transferSession || transferRole !== 'host') {
      throw new Error('Remote file access unavailable');
    }
    const buf = await readFileSlice(filePath, offset, length);
    return new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
  });

  ipcMain.on('maia:clipboard-sync', (event, id, enabled) => {
    if (event.senderFrame !== mainWindow?.webContents.mainFrame || !transferSession ||
        id !== transferSession) return;
    stopClipboardSync();
    if (!enabled) return;
    lastClipboardText = clipboard.readText();
    clipboardTimer = setInterval(() => {
      const text = clipboard.readText();
      if (text === lastClipboardText) return;
      lastClipboardText = text;
      if (text && text.length <= 64000) event.sender.send('maia:clipboard-change', id, text);
    }, 300);
  });

  ipcMain.handle('maia:read-clipboard', (event, id) => {
    if (event.senderFrame !== mainWindow?.webContents.mainFrame || !transferSession ||
        id !== transferSession || !mainWindow.isFocused()) {
      throw new Error('Clipboard transfer unavailable');
    }
    return clipboard.readText();
  });

  // Chromium rejects navigator.clipboard.writeText in a background window.
  ipcMain.handle('maia:write-clipboard', (event, id, text) => {
    if (event.senderFrame !== mainWindow?.webContents.mainFrame || !transferSession ||
        id !== transferSession || typeof text !== 'string' || text.length > 64000) {
      throw new Error('Clipboard transfer unavailable');
    }
    clipboard.writeText(text);
    if (clipboardTimer) lastClipboardText = text;
    if (clipboard.readText() !== text) throw new Error('Clipboard write failed');
  });

  ipcMain.on('maia:audit-log', (_event, entry) => {
    if (entry && typeof entry.event === 'string') {
      localAudit?.record(entry.event, entry.details || {});
    }
  });

  ipcMain.handle('maia:get-trusted-state', () => trustedPeers.load());
  ipcMain.handle('maia:set-unattended', (_event, enabled) => trustedPeers.setUnattendedEnabled(enabled));
  ipcMain.handle('maia:trust-peer', (_event, peer) => trustedPeers.trustPeer(peer));
  ipcMain.handle('maia:find-trusted-peer', (_event, fingerprint) => trustedPeers.findTrustedPeer(fingerprint));
  ipcMain.handle('maia:clear-trusted-peers', () => trustedPeers.clearAll());

  createTray();
  createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  inputBridge?.dispose();
  if (process.platform !== 'darwin') app.quit();
});

app.on('before-quit', () => {
  stopControl();
  powerGuard?.stop();
});

app.on('will-quit', () => {
  powerGuard?.stop();
});
