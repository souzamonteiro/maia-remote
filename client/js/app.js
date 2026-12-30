import { showLatestFrame } from './live-display.js';
import { fileReceiver, sendFile, sendMessage } from './transfer.js';
import { SignalingClient } from './signaling.js';
import { RemotePeerSession, videoProfile } from './webrtc.js';
import { attachInputCapture } from './input-capture.js';
import { detectLanguage, applyTranslations, translate } from './i18n.js';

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
  sessionStatus: document.getElementById('sessionStatus'),
  trustedNames: document.getElementById('trustedNames'),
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
  autoClipboard: document.getElementById('autoClipboard'),
  autoClipboardWrap: document.getElementById('autoClipboardWrap'),
  syncClipboardBtn: document.getElementById('syncClipboardBtn'),
  sendFileBtn: document.getElementById('sendFileBtn'),
  fileInput: document.getElementById('fileInput'),
  fullscreenBtn: document.getElementById('fullscreenBtn'),
  disconnectBtn: document.getElementById('disconnectBtn'),
  hostDisconnectBtn: document.getElementById('hostDisconnectBtn'),
  liveDisplay: document.getElementById('liveDisplay'),
  liveCanvas: document.getElementById('liveCanvas'),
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
let isLinux = false;
let macViewer = false;
let hostRtcConfig;
let currentSession = null;
let peerSession = null;
let localStream = null;
let inputController = null;
let stopDisplay = null;
let rightClickArmed = false;
let pendingIncoming = null;
let hostAttempt = null;
let startAuthorizedHostSession = null;

function formatTelemetry({ codec, lost, bufferMs, decodeMs, captureFps, limitation, rttMs, fps, width, height, mbps }) {
  const parts = [];
  if (codec) parts.push(codec);
  if (lost > 0) parts.push(`loss ${lost} pkt`);
  if (width && height) parts.push(`${width}x${height}`);
  if (fps !== null) parts.push(captureFps == null ? `${fps} fps` : `${captureFps} → ${fps} fps`);
  if (limitation) parts.push(limitation);
  if (rttMs !== null) parts.push(`RTT ${rttMs} ms`);
  if (Number.isFinite(bufferMs)) parts.push(`buffer ${bufferMs} ms`);
  if (Number.isFinite(decodeMs)) parts.push(`decode ${decodeMs} ms`);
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

function refreshTrustedUi(state) {
  if (!state) return;
  el.unattendedControls.hidden = false;
  el.unattendedToggle.checked = Boolean(state.unattendedEnabled);
  const count = state.peers?.length || 0;
  el.trustedNames.textContent = state.peers.map(peer => peer.displayName).join(', ');
  el.clearTrustedBtn.hidden = count === 0;
  el.clearTrustedBtn.textContent = `${translate('clearTrusted')} (${count})`;
}

function setStatus(text, type = '') {
  if (!el.sessionView.hidden) {
    el.sessionStatus.textContent = text;
    el.sessionStatus.className = `status-message ${type}`;
    return;
  }
  el.connectStatus.textContent = text;
  el.connectStatus.className = `status-message ${type}`.trim();
}

let pendingClipboard;

function clearClipboardReceipt() {
  clearTimeout(pendingClipboard?.timer);
  pendingClipboard = null;
}

function cleanupSession() {
  clearClipboardReceipt();
  hostAttempt?.abort();
  hostAttempt = null;
  pendingIncoming = null;
  el.authModal.hidden = true;
  el.sessionStatus.textContent = '';
  el.fileInput.value = '';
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
  stopDisplay?.();
  stopDisplay = null;
  el.liveCanvas.hidden = true;
  el.liveCanvas.width = 0;
  el.remoteVideo.hidden = false;
  el.remoteVideo.srcObject = null;
  currentSession = null;
  el.sessionView.hidden = true;
  el.lobbyView.hidden = false;
  el.hostActiveOverlay.hidden = true;
  el.autoClipboard.checked = false;
  el.autoClipboardWrap.hidden = true;
  el.syncClipboardBtn.hidden = true;
  el.sendFileBtn.hidden = true;
  el.connectBtn.disabled = false;
  desktopApi?.setViewerActive?.(false);
  desktopApi?.setTransferSession?.(null);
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

async function captureDesktopScreen({ maxFramerate: maxFrameRate, maxWidth, maxHeight }) {
  const limits = maxWidth ? { maxWidth, maxHeight } : {};
  // PipeWire opens the system picker when the stream starts. Enumerating
  // sources first would start and tear down a second capture in Electron.
  const sources = isWayland ? [{ id: 'screen:0:0' }] : await desktopApi.getScreenSources();
  if (!sources.length) {
    return navigator.mediaDevices.getDisplayMedia({
      audio: false,
      video: {
        frameRate: { ideal: maxFrameRate, max: maxFrameRate },
        ...(maxWidth ? { width: { max: maxWidth }, height: { max: maxHeight } } : {}),
      },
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
        ...limits,
        maxFrameRate,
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

  if (isDesktop) {
    el.qualitySelectWrap.hidden = false;
    identity = await desktopApi.getIdentity();
    const plat = await desktopApi.getPlatformInfo();
    macViewer = plat.platform === 'darwin';
    if (typeof MediaStreamTrackProcessor === 'function') {
      document.getElementById('liveDisplayWrap').hidden = false;
      el.liveDisplay.checked = macViewer;
    }
    isLinux = plat.platform === 'linux';
    if (isLinux) el.qualitySelect.value = 'interactive';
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
    challengeNonce = null;
    el.serverStatus.textContent = 'Disconnected';
    cleanupSession();
  });

  function transfers(sessionId, allowed) {
    el.syncClipboardBtn.hidden = el.sendFileBtn.hidden = !allowed;
    el.syncClipboardBtn.disabled = el.sendFileBtn.disabled = true;
    desktopApi?.setTransferSession?.(allowed ? sessionId : null);
    if (!allowed) return {};
    const receive = fileReceiver();
    const active = () => currentSession?.id === sessionId;
    return {
      onTransferReady(ready) {
        if (!active()) return;
        el.autoClipboardWrap.hidden = !ready || !desktopApi?.setClipboardSync;
        if (!ready) {
          el.autoClipboard.checked = false;
          desktopApi?.setClipboardSync?.(sessionId, false);
        }
        el.syncClipboardBtn.disabled = el.sendFileBtn.disabled = !ready;
      },
      async onTransferMessage(msg) {
        if (!active() || !msg || typeof msg !== 'object') return;
        try {
          if (msg.kind === 'clipboard' && typeof msg.text === 'string') {
            const channel = peerSession.transferChannel;
            const ack = ok => typeof msg.id === 'string' && msg.id.length <= 64 && active()
              ? sendMessage(channel, { kind: 'clipboardAck', id: msg.id, ok }) : undefined;
            try {
              if (desktopApi?.writeClipboard) await desktopApi.writeClipboard(sessionId, msg.text);
              else await navigator.clipboard.writeText(msg.text);
            } catch (error) {
              await ack(false);
              throw error;
            }
            await ack(true);
            if (active()) setStatus(translate('clipboardReceived'), 'ok');
            return;
          }
          if (msg.kind === 'clipboardAck') {
            if (pendingClipboard && msg.id === pendingClipboard.id) {
              clearClipboardReceipt();
              if (msg.ok === true) setStatus(translate('clipboardSent'), 'ok');
              else setStatus(translate('clipboardFailed'), 'error');
            }
            return;
          }
          const file = receive(msg);
          if (!file) return;
          const a = document.createElement('a');
          a.href = URL.createObjectURL(file);
          a.download = file.name;
          a.click();
          setTimeout(() => URL.revokeObjectURL(a.href), 60000);
          setStatus(`${translate('fileReceived')} ${file.name}`, 'ok');
        } catch (err) {
          if (active()) setStatus(err.message, 'error');
        }
      },
    };
  }

  startAuthorizedHostSession = async (req, granted, autoAuthorized = false, remember = false) => {
    if (pendingIncoming !== req || hostAttempt) return;
    const attempt = new AbortController();
    hostAttempt = attempt;
    try {
      const profile = videoProfile(el.qualitySelect.value, isLinux);
      const stream = await captureDesktopScreen(profile);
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
      desktopApi?.setSessionActive?.(Boolean(granted.controlInput), true);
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
        ...transfers(req.sessionId, granted.transferFiles),
        onStateChange: state => {
          el.sessionStats.textContent = `ICE: ${state}`;
        },
        onStats: stats => {
          const text = formatTelemetry(stats);
          if (text) el.sessionStats.textContent = text;
        },
        onError: err => setStatus(err.message, 'error'),
      });

      await peerSession.startAsHost(localStream, { profile, enableTransfer: granted.transferFiles });
      if (attempt.signal.aborted) return;
      if (remember) {
        desktopApi.trustPeer({
          fingerprint: req.controllerFingerprint,
          displayName: req.controllerName,
          permissions: granted,
        }).then(refreshTrustedUi).catch(err => setStatus(err.message, 'error'));
      }
    } catch (err) {
      if (attempt.signal.aborted) return;
      try {
        if (currentSession?.id === req.sessionId) {
          signaling.send('session.end', { sessionId: req.sessionId });
        } else {
          signaling.request('session.authorize', { sessionId: req.sessionId, accepted: false }).catch(() => {});
        }
      } catch { /* Signaling disconnected. */ }
      cleanupSession();
      setStatus(`Failed to start host session: ${err.name}: ${err.message}`, 'error');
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
      const trusted = await desktopApi.findTrustedPeer(payload.controllerFingerprint).catch(() => null);
      if (pendingIncoming !== payload) return;
      const requested = payload.requestedPermissions;
      if (trusted && requested && (!requested.controlInput || trusted.permissions.controlInput) &&
          (!requested.transferFiles || trusted.permissions.transferFiles)) {
        await startAuthorizedHostSession(payload, {
          viewScreen: true,
          controlInput: Boolean(requested.controlInput),
          transferFiles: Boolean(requested.transferFiles),
        }, true);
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
    desktopApi?.setViewerActive?.(true);
    const allowTransfer = Boolean(payload.permissions?.transferFiles);

    peerSession = new RemotePeerSession({
      signaling,
      sessionId: payload.sessionId,
      role: 'controller',
      macViewer,
      rtcConfig: payload.rtcConfig,
      onTrack: (track, stream) => {
        if (track.kind !== 'video' || currentSession?.id !== payload.sessionId) return;
        stopDisplay?.();
        stopDisplay = null;
        const display = direct => {
          inputController?.dispose();
          inputController = null;
          el.liveCanvas.hidden = !direct;
          el.remoteVideo.hidden = direct;
          el.remoteVideo.srcObject = direct ? null : stream;
          if (payload.permissions?.controlInput) {
            const surface = direct ? el.liveCanvas : el.remoteVideo;
            inputController = attachInputCapture(surface, evt => peerSession?.sendInput(evt), {
              mobileKeyInput: el.mobileKeyInput,
              onRightClickConsumed: () => {
                rightClickArmed = false;
                el.rightClickBtn.classList.remove('active');
              },
            });
          }
        };
        display(el.liveDisplay.checked);
        if (el.liveDisplay.checked) {
          stopDisplay = showLatestFrame(track, el.liveCanvas, () => display(false));
        }
      },
      ...transfers(payload.sessionId, allowTransfer),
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
    cleanupSession();
    setStatus('Session ended.');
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

  const remember = Boolean(isDesktop && el.trustDeviceCheckbox.checked && req.controllerVerified && req.controllerFingerprint);
  await startAuthorizedHostSession(req, granted, false, remember);
});

el.unattendedToggle.addEventListener('change', async () => {
  if (!isDesktop) return;
  try {
    refreshTrustedUi(await desktopApi.setUnattendedEnabled(el.unattendedToggle.checked));
  } catch (err) {
    el.unattendedToggle.checked = !el.unattendedToggle.checked;
    setStatus(err.message, 'error');
  }
});

el.clearTrustedBtn.addEventListener('click', async () => {
  if (!isDesktop) return;
  try {
    refreshTrustedUi(await desktopApi.clearTrustedPeers());
  } catch (err) {
    setStatus(err.message, 'error');
  }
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
    (el.liveCanvas.hidden ? el.remoteVideo : el.liveCanvas).requestFullscreen?.();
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

async function sendClipboardText(peer, text) {
  const id = crypto.randomUUID();
  clearClipboardReceipt();
  pendingClipboard = { id };
  try {
    await sendMessage(peer.transferChannel, { kind: 'clipboard', id, text });
    if (pendingClipboard?.id !== id) return;
    setStatus(translate('clipboardWaiting'), 'info');
    pendingClipboard.timer = setTimeout(() => {
      clearClipboardReceipt();
      setStatus(translate('clipboardUnconfirmed'), 'error');
    }, 8000);
  } catch (error) {
    if (pendingClipboard?.id === id) clearClipboardReceipt();
    throw error;
  }
}

el.autoClipboard.addEventListener('change', () => {
  if (currentSession && !el.autoClipboardWrap.hidden) {
    desktopApi.setClipboardSync(currentSession.id, el.autoClipboard.checked);
  }
});

desktopApi?.onClipboardChange?.((id, text) => {
  if (id !== currentSession?.id || !el.autoClipboard.checked) return;
  const peer = peerSession;
  sendClipboardText(peer, text).catch(error => {
    if (peer === peerSession) setStatus(error.message, 'error');
  });
});

el.syncClipboardBtn.addEventListener('click', async () => {
  const peer = peerSession;
  if (!peer?.transferChannel) return;
  try {
    const text = desktopApi?.readClipboard
      ? await desktopApi.readClipboard(currentSession.id) : await navigator.clipboard.readText();
    if (peer !== peerSession) return;
    if (!text) throw new Error(translate('clipboardEmpty'));
    await sendClipboardText(peer, text);
  } catch (err) {
    if (peer === peerSession) setStatus(err.message, 'error');
  }
});

el.sendFileBtn.addEventListener('click', () => el.fileInput.click());

el.fileInput.addEventListener('change', async () => {
  const file = el.fileInput.files?.[0];
  const peer = peerSession;
  el.fileInput.value = '';
  if (!file || !peer?.transferChannel || el.sendFileBtn.disabled) return;
  el.sendFileBtn.disabled = true;
  try {
    await sendFile(peer.transferChannel, file, percent => {
      if (peer === peerSession) setStatus(`${file.name} · ${percent}%`);
    });
    if (peer === peerSession) setStatus(`${translate('fileSent')} ${file.name}`, 'ok');
  } catch (err) {
    if (peer === peerSession) setStatus(err.message, 'error');
  } finally {
    if (peer === peerSession) el.sendFileBtn.disabled = peer.transferChannel.readyState !== 'open';
  }
});

init();
