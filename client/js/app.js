import { SignalingClient } from './signaling.js';
import { RemotePeerSession } from './webrtc.js';
import { attachInputCapture } from './input-capture.js';
import { detectLanguage, applyTranslations } from './i18n.js';

const desktopApi = window.maiaDesktop || null;
const isDesktop = Boolean(desktopApi);

const el = {
  langSelect: document.getElementById('langSelect'),
  connectionDot: document.getElementById('connectionDot'),
  modeBadge: document.getElementById('modeBadge'),
  serverStatus: document.getElementById('serverStatus'),
  hostCard: document.getElementById('hostCard'),
  hostStatusPill: document.getElementById('hostStatusPill'),
  myAddress: document.getElementById('myAddress'),
  copyAddressBtn: document.getElementById('copyAddressBtn'),
  hostHint: document.getElementById('hostHint'),
  screenSelectWrap: document.getElementById('screenSelectWrap'),
  screenSelect: document.getElementById('screenSelect'),
  qualitySelectWrap: document.getElementById('qualitySelectWrap'),
  qualitySelect: document.getElementById('qualitySelect'),
  unattendedControls: document.getElementById('unattendedControls'),
  unattendedToggle: document.getElementById('unattendedToggle'),
  clearTrustedBtn: document.getElementById('clearTrustedBtn'),
  osPermissionNote: document.getElementById('osPermissionNote'),
  connectForm: document.getElementById('connectForm'),
  remoteAddressInput: document.getElementById('remoteAddressInput'),
  reqControlInput: document.getElementById('reqControlInput'),
  reqTransferFiles: document.getElementById('reqTransferFiles'),
  connectBtn: document.getElementById('connectBtn'),
  connectStatus: document.getElementById('connectStatus'),
  recentWrap: document.getElementById('recentWrap'),
  recentList: document.getElementById('recentList'),
  webDownloadHint: document.getElementById('webDownloadHint'),
  lobbyView: document.getElementById('lobbyView'),
  sessionView: document.getElementById('sessionView'),
  sessionTitle: document.getElementById('sessionTitle'),
  sessionRoleBadge: document.getElementById('sessionRoleBadge'),
  sessionStats: document.getElementById('sessionStats'),
  mobileKeyboardBtn: document.getElementById('mobileKeyboardBtn'),
  rightClickBtn: document.getElementById('rightClickBtn'),
  escKeyBtn: document.getElementById('escKeyBtn'),
  ctrlAltDelBtn: document.getElementById('ctrlAltDelBtn'),
  mobileKeyInput: document.getElementById('mobileKeyInput'),
  syncClipboardBtn: document.getElementById('syncClipboardBtn'),
  sendFileBtn: document.getElementById('sendFileBtn'),
  fileInput: document.getElementById('fileInput'),
  fullscreenBtn: document.getElementById('fullscreenBtn'),
  disconnectBtn: document.getElementById('disconnectBtn'),
  hostDisconnectBtn: document.getElementById('hostDisconnectBtn'),
  remoteVideo: document.getElementById('remoteVideo'),
  hostActiveOverlay: document.getElementById('hostActiveOverlay'),
  accessibilityPending: document.getElementById('accessibilityPending'),
  hostActivePeer: document.getElementById('hostActivePeer'),
  authModal: document.getElementById('authModal'),
  authRequesterText: document.getElementById('authRequesterText'),
  grantControlInput: document.getElementById('grantControlInput'),
  grantTransferFiles: document.getElementById('grantTransferFiles'),
  trustDeviceWrap: document.getElementById('trustDeviceWrap'),
  trustDeviceCheckbox: document.getElementById('trustDeviceCheckbox'),
  declineBtn: document.getElementById('declineBtn'),
  acceptBtn: document.getElementById('acceptBtn'),
};

function getSignalingUrl() {
  const params = new URLSearchParams(window.location.search);
  if (params.get('server')) return params.get('server');
  if (window.location.protocol === 'http:' || window.location.protocol === 'https:') {
    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const base = window.location.pathname.endsWith('/')
      ? window.location.pathname
      : window.location.pathname.replace(/[^/]+$/, '');
    return `${proto}//${window.location.host}${base}ws`;
  }
  return 'ws://127.0.0.1:3091/ws';
}

const signaling = new SignalingClient(getSignalingUrl());
let isWayland = false;
let hostRtcConfig;
let currentSession = null;
let peerSession = null;
let localStream = null;
let inputController = null;
let rightClickArmed = false;
let pendingIncoming = null;
let hostAttempt = null;
let startAuthorizedHostSession = null;

function formatTelemetry({ rttMs, fps, width, height, mbps }) {
  const parts = [];
  if (width && height) parts.push(`${width}x${height}`);
  if (fps !== null) parts.push(`${fps} fps`);
  if (rttMs !== null) parts.push(`${rttMs} ms`);
  if (mbps !== null) parts.push(`${mbps} Mbps`);
  return parts.join(' · ');
}
function loadRecentConnections() {
  try {
    const raw = localStorage.getItem('maiaRemoteRecent');
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function saveRecentConnection(address, name) {
  try {
    const list = loadRecentConnections().filter(item => item.address !== address);
    list.unshift({ address, name: name || address });
    localStorage.setItem('maiaRemoteRecent', JSON.stringify(list.slice(0, 5)));
    renderRecentConnections();
  } catch {
    // Ignore storage errors
  }
}

function renderRecentConnections() {
  const list = loadRecentConnections();
  el.recentList.innerHTML = '';
  el.recentWrap.hidden = list.length === 0;
  for (const item of list) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'recent-chip';
    btn.textContent = item.name && item.name !== item.address ? `${item.name} (${item.address})` : item.address;
    btn.addEventListener('click', () => {
      el.remoteAddressInput.value = item.address;
      el.remoteAddressInput.focus();
    });
    el.recentList.appendChild(btn);
  }
}

function setStatus(text, type = '') {
  el.connectStatus.textContent = text;
  el.connectStatus.className = `status-message ${type}`.trim();
}

function cleanupSession() {
  hostAttempt?.abort();
  hostAttempt = null;
  pendingIncoming = null;
  el.authModal.hidden = true;
  el.accessibilityPending.hidden = true;
  inputController?.dispose();
  inputController = null;
  rightClickArmed = false;
  el.rightClickBtn.classList.remove('active');
  peerSession?.close();
  peerSession = null;
  if (localStream) {
    for (const t of localStream.getTracks()) t.stop();
    localStream = null;
  }
  el.remoteVideo.srcObject = null;
  currentSession = null;
  el.sessionView.hidden = true;
  el.lobbyView.hidden = false;
  el.hostActiveOverlay.hidden = true;
  el.syncClipboardBtn.hidden = true;
  el.sendFileBtn.hidden = true;
  el.connectBtn.disabled = false;
  desktopApi?.releaseAllKeys?.();
  desktopApi?.setSessionActive?.(false);
}

// Electron can return a live track before the Wayland picker is accepted.
// Do not authorize input or negotiate WebRTC until the first video frame.
async function waitForScreenFrame(stream, signal) {
  const video = document.createElement('video');
  const track = stream.getVideoTracks()[0];
  video.muted = true;
  let timeout;
  try {
    await new Promise((resolve, reject) => {
      const cancel = () => reject(new Error('Screen sharing cancelled'));
      if (!track || track.readyState === 'ended') return cancel();
      signal.addEventListener('abort', cancel, { once: true });
      track.onended = cancel;
      video.onloadeddata = resolve;
      timeout = setTimeout(() => reject(new Error('Screen selection timed out')), 90000);
      video.srcObject = stream;
      video.play().catch(reject);
    });
  } finally {
    clearTimeout(timeout);
    if (track) {
      signal.removeEventListener('abort', track.onended);
      track.onended = null;
    }
    video.srcObject = null;
  }
}

async function captureDesktopScreen() {
  // PipeWire opens the system picker when the stream starts. Enumerating
  // sources first would start and tear down a second capture in Electron.
  const sources = isWayland ? [{ id: 'screen:0:0' }] : await desktopApi.getScreenSources();
  if (!sources.length) {
    return navigator.mediaDevices.getDisplayMedia({
      audio: false,
      video: { frameRate: { ideal: 30, max: 60 } },
    });
  }
  const chosenId = el.screenSelect?.value;
  const primary = sources.find(s => s.id === chosenId) || sources[0];
  return navigator.mediaDevices.getUserMedia({
    audio: false,
    video: {
      mandatory: {
        chromeMediaSource: 'desktop',
        chromeMediaSourceId: primary.id,
        maxFrameRate: 30,
      },
    },
  });
}

async function init() {
  desktopApi?.onAccessibilityPending?.(pending => {
    el.accessibilityPending.hidden = !pending || currentSession?.role !== 'host';
  });
  const initialLang = detectLanguage();
  el.langSelect.value = initialLang;
  applyTranslations(initialLang);
  el.langSelect.addEventListener('change', () => applyTranslations(el.langSelect.value));

  el.modeBadge.textContent = isDesktop ? 'Maia Remote Desktop' : 'Maia Remote Web';
  renderRecentConnections();
  if (!isDesktop) {
    el.hostCard.hidden = true;
    el.lobbyView.classList.add('controller-only');
    el.webDownloadHint.hidden = false;
  }

  const queryParams = new URLSearchParams(window.location.search);
  const prefillAddress = queryParams.get('connect');
  if (prefillAddress) {
    el.remoteAddressInput.value = prefillAddress;
  }

  let identity = {
    displayName: queryParams.get('name')?.trim() || 'Web Technician',
    platform: navigator.platform || 'web',
    publicKey: null,
  };
  let challengeNonce = null;
  signaling.on('auth.challenge', payload => {
    challengeNonce = payload?.nonce || null;
  });

  function refreshTrustedUi(state) {
    if (!state) return;
    el.unattendedControls.hidden = false;
    el.unattendedToggle.checked = Boolean(state.unattendedEnabled);
    const count = state.peers?.length || 0;
    el.clearTrustedBtn.hidden = count === 0;
    el.clearTrustedBtn.textContent = `Clear Trusted (${count})`;
  }

  if (isDesktop) {
    el.qualitySelectWrap.hidden = false;
    identity = await desktopApi.getIdentity();
    const plat = await desktopApi.getPlatformInfo();
    isWayland = Boolean(plat.isWayland);
    if (plat.permissionWarning) {
      el.osPermissionNote.hidden = false;
      el.osPermissionNote.textContent = plat.permissionWarning;
    }
    refreshTrustedUi(await desktopApi.getTrustedState());
    if (!isWayland) {
      desktopApi
        .getScreenSources()
        .then(sources => {
          if (sources.length > 1) {
            el.screenSelect.innerHTML = '';
            for (const s of sources) {
              const opt = document.createElement('option');
              opt.value = s.id;
              opt.textContent = s.name;
              el.screenSelect.appendChild(opt);
            }
            el.screenSelectWrap.hidden = false;
          }
        })
        .catch(() => {});
    }
  }

  signaling.on('reconnecting', ({ delayMs }) => {
    el.connectionDot.className = 'brand-dot';
    el.serverStatus.textContent = `Reconnecting (${Math.round(delayMs / 1000)}s)...`;
  });

  signaling.on('close', () => {
    el.connectionDot.className = 'brand-dot offline';
    el.serverStatus.textContent = 'Disconnected';
    cleanupSession();
  });

  const incomingFiles = new Map();
  function handleTransferMessage(msg) {
    if (!msg || typeof msg !== 'object') return;
    if (msg.kind === 'clipboard' && typeof msg.text === 'string') {
      navigator.clipboard?.writeText(msg.text).catch(() => {});
      setStatus('Clipboard synced from remote peer.', 'ok');
    } else if (msg.kind === 'fileStart') {
      incomingFiles.set(msg.id, { name: msg.name || 'download.bin', chunks: [], total: msg.total || 0 });
    } else if (msg.kind === 'fileChunk') {
      const entry = incomingFiles.get(msg.id);
      if (entry && typeof msg.data === 'string') {
        const bin = Uint8Array.from(atob(msg.data), c => c.charCodeAt(0));
        entry.chunks.push(bin);
      }
    } else if (msg.kind === 'fileEnd') {
      const entry = incomingFiles.get(msg.id);
      if (entry) {
        incomingFiles.delete(msg.id);
        const blob = new Blob(entry.chunks);
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = entry.name;
        a.click();
        URL.revokeObjectURL(url);
        setStatus(`Received file: ${entry.name}`, 'ok');
      }
    }
  }

  startAuthorizedHostSession = async (req, granted, autoAuthorized = false) => {
    if (pendingIncoming !== req || hostAttempt) return;
    const attempt = new AbortController();
    hostAttempt = attempt;
    try {
      const stream = await captureDesktopScreen();
      if (attempt.signal.aborted) {
        for (const track of stream.getTracks()) track.stop();
        return;
      }
      localStream = stream;
      if (isWayland) await waitForScreenFrame(stream, attempt.signal);
      if (attempt.signal.aborted) return;
      const res = await signaling.request('session.authorize', {
        sessionId: req.sessionId,
        accepted: true,
        permissions: granted,
      });

      if (attempt.signal.aborted) return;
      pendingIncoming = null;
      currentSession = { id: req.sessionId, role: 'host' };
      desktopApi?.setSessionActive?.(Boolean(granted.controlInput));
      localStream.getVideoTracks()[0].addEventListener('ended', () => {
        if (currentSession?.id === req.sessionId) handleDisconnect();
      }, { once: true });
      desktopApi?.logAudit?.(autoAuthorized ? 'session.auto_authorized' : 'session.started', {
        sessionId: req.sessionId,
        controllerAddress: req.controllerAddress,
        controllerFingerprint: req.controllerFingerprint || null,
        permissions: granted,
      });
      el.lobbyView.hidden = true;
      el.sessionView.hidden = false;
      el.hostActiveOverlay.hidden = false;
      el.sessionRoleBadge.textContent = 'Host';
      el.sessionTitle.textContent = `Sharing with ${req.controllerName}`;
      el.hostActivePeer.textContent = `${req.controllerName} (${req.controllerAddress}) is connected.`;

      peerSession = new RemotePeerSession({
        signaling,
        sessionId: res.payload.sessionId,
        role: 'host',
        rtcConfig: hostRtcConfig,
        onInputMessage: msg => {
          if (granted.controlInput) {
            desktopApi?.sendInputEvent?.(msg);
          }
        },
        onTransferMessage: msg => {
          if (granted.transferFiles) {
            handleTransferMessage(msg);
          }
        },
        onStateChange: state => {
          el.sessionStats.textContent = `ICE: ${state}`;
        },
        onStats: stats => {
          const text = formatTelemetry(stats);
          if (text) el.sessionStats.textContent = text;
        },
        onError: err => setStatus(err.message, 'error'),
      });

      await peerSession.startAsHost(localStream, { enableTransfer: granted.transferFiles });
      if (attempt.signal.aborted) return;
      await peerSession.applyQualityPreset(el.qualitySelect?.value || 'balanced');
    } catch (err) {
      if (attempt.signal.aborted) return;
      try {
        if (currentSession?.id === req.sessionId) {
          signaling.send('session.end', { sessionId: req.sessionId });
        } else {
          signaling.request('session.authorize', { sessionId: req.sessionId, accepted: false }).catch(() => {});
        }
      } catch { /* Signaling disconnected. */ }
      setStatus(`Failed to start host session: ${err.name}: ${err.message}`, 'error');
      cleanupSession();
    } finally {
      if (hostAttempt === attempt) hostAttempt = null;
    }
  };

  signaling.on('session.incoming', async payload => {
    if (!isDesktop) return;
    if (hostAttempt || currentSession || pendingIncoming || el.connectBtn.disabled) {
      signaling.request('session.authorize', { sessionId: payload.sessionId, accepted: false, reason: 'Device busy' }).catch(() => {});
      return;
    }
    pendingIncoming = payload;
    desktopApi?.logAudit?.('session.incoming', {
      sessionId: payload.sessionId,
      controllerName: payload.controllerName,
      controllerAddress: payload.controllerAddress,
    });

    if (payload.controllerVerified && payload.controllerFingerprint) {
      const trusted = await desktopApi.findTrustedPeer(payload.controllerFingerprint);
      if (pendingIncoming !== payload) return;
      if (trusted) {
        await startAuthorizedHostSession(payload, trusted.permissions, true);
        return;
      }
    }

    el.authRequesterText.textContent = `${payload.controllerName} (${payload.controllerPlatform}) would like to access your computer.`;
    el.grantControlInput.checked = Boolean(payload.requestedPermissions?.controlInput);
    el.grantTransferFiles.checked = Boolean(payload.requestedPermissions?.transferFiles);
    el.trustDeviceWrap.hidden = !(payload.controllerVerified && payload.controllerFingerprint);
    el.trustDeviceCheckbox.checked = false;
    el.authModal.hidden = false;
  });

  signaling.on('session.rejected', payload => {
    if (currentSession?.id !== payload.sessionId) return;
    setStatus(`Connection declined: ${payload.reason || 'Rejected by host'}`, 'error');
    el.connectBtn.disabled = false;
    currentSession = null;
  });

  signaling.on('session.accepted', payload => {
    if (!currentSession || payload.sessionId !== currentSession.id) return;
    setStatus('Authorized! Establishing encrypted P2P connection...', 'ok');

    el.lobbyView.hidden = true;
    el.sessionView.hidden = false;
    el.hostActiveOverlay.hidden = true;
    el.sessionRoleBadge.textContent = 'Controller';
    el.sessionTitle.textContent = `Connected to ${currentSession.hostAddress}`;
    saveRecentConnection(currentSession.hostAddress, currentSession.hostName);
    const allowTransfer = Boolean(payload.permissions?.transferFiles);
    el.syncClipboardBtn.hidden = !allowTransfer;
    el.sendFileBtn.hidden = !allowTransfer;

    peerSession = new RemotePeerSession({
      signaling,
      sessionId: payload.sessionId,
      role: 'controller',
      rtcConfig: payload.rtcConfig,
      onTrack: (_track, stream) => {
        el.remoteVideo.srcObject = stream;
        if (payload.permissions?.controlInput) {
          inputController = attachInputCapture(el.remoteVideo, evt => peerSession?.sendInput(evt), {
            mobileKeyInput: el.mobileKeyInput,
            onRightClickConsumed: () => {
              rightClickArmed = false;
              el.rightClickBtn.classList.remove('active');
            },
          });
        }
      },
      onTransferMessage: handleTransferMessage,
      onStateChange: state => {
        el.sessionStats.textContent = `ICE: ${state}`;
      },
      onStats: stats => {
        const text = formatTelemetry(stats);
        if (text) el.sessionStats.textContent = text;
      },
      onError: err => setStatus(err.message, 'error'),
    });
  });

  signaling.on('session.closed', payload => {
    if (payload.sessionId !== (currentSession?.id ?? pendingIncoming?.sessionId)) return;
    setStatus('Session ended.');
    cleanupSession();
  });

  async function registerDevice() {
    let signature = null;
    if (isDesktop && identity.publicKey) {
      if (!challengeNonce) {
        await new Promise(resolve => {
          const onChallenge = () => {
            signaling.off('auth.challenge', onChallenge);
            resolve();
          };
          signaling.on('auth.challenge', onChallenge);
          setTimeout(resolve, 1500);
        });
      }
      if (challengeNonce) {
        signature = await desktopApi.signChallenge(challengeNonce);
      }
    }
    const res = await signaling.request('device.register', {
      displayName: identity.displayName,
      platform: identity.platform,
      mode: isDesktop ? 'host' : 'controller',
      publicKey: identity.publicKey,
      signature,
    });

    hostRtcConfig = res.payload.rtcConfig;
    el.connectionDot.className = 'brand-dot online';
    el.serverStatus.textContent = 'Connected';

    if (isDesktop) {
      el.hostStatusPill.textContent = 'Ready to receive connections';
      el.hostStatusPill.classList.add('ready');
      el.myAddress.textContent = res.payload.formattedAddress;
      el.copyAddressBtn.disabled = false;
    } else {
      el.myAddress.textContent = res.payload.formattedAddress;
      el.hostHint.textContent = 'Web mode acts as a controller. Use the Desktop app to receive incoming connections.';
    }
  }

  let hasConnectedOnce = false;
  signaling.on('open', () => {
    if (hasConnectedOnce) {
      registerDevice().catch(err => setStatus(err.message, 'error'));
    }
  });

  try {
    await signaling.connect();
    hasConnectedOnce = true;
    await registerDevice();
  } catch (err) {
    el.connectionDot.className = 'brand-dot offline';
    el.serverStatus.textContent = 'Offline';
    setStatus(err.message, 'error');
  }
}

el.copyAddressBtn.addEventListener('click', async () => {
  await navigator.clipboard.writeText(el.myAddress.textContent.trim());
  el.copyAddressBtn.textContent = 'Copied';
  setTimeout(() => {
    el.copyAddressBtn.textContent = 'Copy';
  }, 1500);
});

el.connectForm.addEventListener('submit', async e => {
  e.preventDefault();
  const targetAddress = el.remoteAddressInput.value.trim();
  if (!targetAddress || pendingIncoming || currentSession || hostAttempt || el.connectBtn.disabled) return;

  el.connectBtn.disabled = true;
  setStatus('Sending remote access request...');
  try {
    const res = await signaling.request('session.request', {
      targetAddress,
      permissions: {
        viewScreen: true,
        controlInput: el.reqControlInput.checked,
        transferFiles: el.reqTransferFiles.checked,
      },
    });
    currentSession = { id: res.payload.sessionId, hostAddress: res.payload.hostAddress, hostName: res.payload.hostName };
    setStatus(`Waiting for ${res.payload.hostName} (${res.payload.hostAddress}) to accept...`);
  } catch (err) {
    setStatus(err.message, 'error');
    el.connectBtn.disabled = false;
  }
});

el.declineBtn.addEventListener('click', async () => {
  if (!pendingIncoming) return;
  const req = pendingIncoming;
  pendingIncoming = null;
  el.authModal.hidden = true;
  desktopApi?.logAudit?.('session.rejected', { sessionId: req.sessionId, controllerAddress: req.controllerAddress });
  await signaling.request('session.authorize', {
    sessionId: req.sessionId,
    accepted: false,
    reason: 'Declined by user',
  });
});

el.acceptBtn.addEventListener('click', async () => {
  if (!pendingIncoming) return;
  const req = pendingIncoming;
  el.authModal.hidden = true;

  const granted = {
    viewScreen: true,
    controlInput: el.grantControlInput.checked,
    transferFiles: el.grantTransferFiles.checked,
  };

  if (isDesktop && el.trustDeviceCheckbox.checked && req.controllerVerified && req.controllerFingerprint) {
    const state = await desktopApi.trustPeer({
      fingerprint: req.controllerFingerprint,
      displayName: req.controllerName,
      permissions: granted,
    });
    refreshTrustedUi(state);
  }

  await startAuthorizedHostSession(req, granted, false);
});

el.unattendedToggle.addEventListener('change', async () => {
  if (!isDesktop) return;
  refreshTrustedUi(await desktopApi.setUnattendedEnabled(el.unattendedToggle.checked));
});

el.clearTrustedBtn.addEventListener('click', async () => {
  if (!isDesktop) return;
  refreshTrustedUi(await desktopApi.clearTrustedPeers());
});

function handleDisconnect() {
  if (currentSession) {
    desktopApi?.logAudit?.('session.ended', { sessionId: currentSession.id });
    signaling.send('session.end', { sessionId: currentSession.id });
  }
  cleanupSession();
}

el.disconnectBtn.addEventListener('click', handleDisconnect);
el.hostDisconnectBtn.addEventListener('click', handleDisconnect);

el.fullscreenBtn.addEventListener('click', () => {
  if (!document.fullscreenElement) {
    el.remoteVideo.requestFullscreen?.();
  } else {
    document.exitFullscreen?.();
  }
});

el.mobileKeyboardBtn.addEventListener('click', () => {
  el.mobileKeyInput.focus();
});

el.rightClickBtn.addEventListener('click', () => {
  rightClickArmed = !rightClickArmed;
  el.rightClickBtn.classList.toggle('active', rightClickArmed);
  inputController?.setNextTapRightClick(rightClickArmed);
});

el.escKeyBtn.addEventListener('click', () => {
  inputController?.sendQuickKey('Escape', 'Escape');
});

el.ctrlAltDelBtn.addEventListener('click', () => {
  inputController?.sendKeyCombo(['ControlLeft', 'AltLeft', 'Delete']);
});

el.syncClipboardBtn.addEventListener('click', async () => {
  if (!peerSession) return;
  try {
    const text = await navigator.clipboard.readText();
    if (peerSession.sendTransfer({ kind: 'clipboard', text })) {
      setStatus('Clipboard sent to remote peer.', 'ok');
    }
  } catch (err) {
    setStatus(`Clipboard read failed: ${err.message}`, 'error');
  }
});

el.sendFileBtn.addEventListener('click', () => {
  el.fileInput.click();
});

el.fileInput.addEventListener('change', async () => {
  const file = el.fileInput.files?.[0];
  el.fileInput.value = '';
  if (!file || !peerSession) return;
  const id = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const buf = new Uint8Array(await file.arrayBuffer());
  const chunkSize = 16384;
  peerSession.sendTransfer({ kind: 'fileStart', id, name: file.name, total: buf.byteLength });
  for (let offset = 0; offset < buf.byteLength; offset += chunkSize) {
    const slice = buf.subarray(offset, offset + chunkSize);
    let binary = '';
    for (let i = 0; i < slice.length; i++) binary += String.fromCharCode(slice[i]);
    peerSession.sendTransfer({ kind: 'fileChunk', id, data: btoa(binary) });
  }
  peerSession.sendTransfer({ kind: 'fileEnd', id });
  setStatus(`Sent file: ${file.name}`, 'ok');
});

init();
