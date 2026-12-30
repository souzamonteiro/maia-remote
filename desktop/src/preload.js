const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('maiaDesktop', {
  getIdentity: () => ipcRenderer.invoke('maia:get-identity'),
  signChallenge: nonce => ipcRenderer.invoke('maia:sign-challenge', nonce),
  getPlatformInfo: () => ipcRenderer.invoke('maia:get-platform-info'),
  getScreenSources: () => ipcRenderer.invoke('maia:get-screen-sources'),
  sendInputEvent: evt => ipcRenderer.send('maia:input-event', evt),
  releaseAllKeys: () => ipcRenderer.send('maia:release-all-keys'),
  onAccessibilityPending: callback => {
    ipcRenderer.on('maia:accessibility-pending', (_event, pending) => callback(pending));
  },
  setTransferSession: (id, role) => ipcRenderer.send('maia:transfer-session', id, role),
  listRemoteDir: (id, dirPath) => ipcRenderer.invoke('maia:list-remote-dir', id, dirPath),
  statRemoteFile: (id, filePath) => ipcRenderer.invoke('maia:stat-remote-file', id, filePath),
  readRemoteFileChunk: (id, filePath, offset, length) => ipcRenderer.invoke('maia:read-remote-file-chunk', id, filePath, offset, length),
  setClipboardSync: (id, enabled) => ipcRenderer.send('maia:clipboard-sync', id, enabled),
  onClipboardChange: callback => {
    ipcRenderer.on('maia:clipboard-change', (_event, id, text) => callback(id, text));
  },
  readClipboard: id => ipcRenderer.invoke('maia:read-clipboard', id),
  writeClipboard: (id, text) => ipcRenderer.invoke('maia:write-clipboard', id, text),
  setViewerActive: active => ipcRenderer.send('maia:viewer-active', Boolean(active)),
  setSessionActive: (active, sharing) => ipcRenderer.send('maia:set-session-active', Boolean(active), Boolean(sharing)),
  logAudit: (event, details) => ipcRenderer.send('maia:audit-log', { event, details }),
  getTrustedState: () => ipcRenderer.invoke('maia:get-trusted-state'),
  setUnattendedEnabled: enabled => ipcRenderer.invoke('maia:set-unattended', Boolean(enabled)),
  trustPeer: peer => ipcRenderer.invoke('maia:trust-peer', peer),
  findTrustedPeer: fingerprint => ipcRenderer.invoke('maia:find-trusted-peer', fingerprint),
  clearTrustedPeers: () => ipcRenderer.invoke('maia:clear-trusted-peers'),
});
