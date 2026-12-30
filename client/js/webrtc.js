const presets = {
  interactive: { maxBitrate: 12_000_000, maxFramerate: 60, maxWidth: 1280, maxHeight: 720 },
  office: { maxBitrate: 1_500_000, maxFramerate: 15 },
  balanced: { maxBitrate: 4_000_000, maxFramerate: 30 },
  smooth: { maxBitrate: 8_000_000, maxFramerate: 60 },
};

export function videoProfile(preset, linux) {
  const cfg = presets[preset] || presets.balanced;
  return { ...cfg, motion: cfg === presets.interactive || (linux && cfg !== presets.office) };
}

// Reorder the negotiated formats without removing retransmission or fallback codecs.
export function preferH264(pc) {
  const codecs = RTCRtpReceiver.getCapabilities?.('video')?.codecs || [];
  const h264 = c => c.mimeType.toLowerCase() === 'video/h264';
  if (!codecs.some(h264)) return;
  const ordered = [...codecs.filter(h264), ...codecs.filter(c => !h264(c))];
  for (const transceiver of pc.getTransceivers()) {
    if (transceiver.receiver.track.kind !== 'video') continue;
    try { transceiver.setCodecPreferences?.(ordered); }
    catch (error) { console.warn('Using default video codecs', error); }
  }
}

export class RemotePeerSession {
  constructor({ signaling, sessionId, role, rtcConfig, macViewer = false, onTrack, onInputMessage, onTransferMessage, onTransferReady, onStateChange, onStats, onError }) {
    this.signaling = signaling;
    this.sessionId = sessionId;
    this.role = role;
    this.macViewer = macViewer;
    this.rtcConfig = rtcConfig || { iceServers: [{ urls: 'stun:stun.l.google.com:19302' }] };
    this.onTrack = onTrack;
    this.onInputMessage = onInputMessage;
    this.onTransferMessage = onTransferMessage;
    this.onTransferReady = onTransferReady;
    this.onStateChange = onStateChange;
    this.onStats = onStats;
    this.onError = onError || (err => console.error(err));

    this.pc = new RTCPeerConnection(this.rtcConfig);
    this.dataChannel = null;
    this.transferChannel = null;
    this.pendingCandidates = [];
    this.closed = false;
    this.iceRestartInFlight = false;
    this.lastBytes = 0;
    this.lastStatsTs = 0;
    this.statsTimer = setInterval(() => this.pollStats(), 2000);

    this.pc.onicecandidate = ({ candidate }) => {
      if (candidate && !this.closed) {
        this.signaling.send('webrtc.iceCandidate', {
          sessionId: this.sessionId,
          ...candidate.toJSON(),
        });
      }
    };

    this.pc.ontrack = ({ track, streams, receiver }) => {
      const stream = streams[0] || new MediaStream([track]);
      if (track.kind === 'video' && 'jitterBufferTarget' in receiver) {
        try { receiver.jitterBufferTarget = 0; } catch { /* Browser default */ }
      }
      this.onTrack?.(track, stream);
    };

    this.pc.onconnectionstatechange = () => {
      this.onStateChange?.(this.pc.connectionState);
      if ((this.pc.connectionState === 'disconnected' || this.pc.connectionState === 'failed') && !this.closed) {
        if (this.role === 'host') {
          this.attemptIceRestart().catch(() => {
            if (this.pc.connectionState === 'failed') {
              this.onError(new Error('Media connection failed. Check STUN/TURN settings.'));
            }
          });
        } else if (this.pc.connectionState === 'failed') {
          this.onError(new Error('Media connection failed. Check STUN/TURN settings.'));
        }
      }
    };

    this.pc.ondatachannel = ({ channel }) => {
      if (channel.label === 'input') {
        this.attachDataChannel(channel);
      } else if (channel.label === 'transfer') {
        this.attachTransferChannel(channel);
      }
    };

    this.handlers = [
      ['webrtc.offer', p => this.handleOffer(p)],
      ['webrtc.answer', p => this.handleAnswer(p)],
      ['webrtc.iceCandidate', p => this.handleIceCandidate(p)],
    ];
    for (const [type, fn] of this.handlers) {
      this.signaling.on(type, fn);
    }
  }

  attachDataChannel(channel) {
    this.dataChannel = channel;
    channel.onmessage = event => {
      try {
        const msg = JSON.parse(event.data);
        this.onInputMessage?.(msg);
      } catch {
        // Ignore malformed control messages
      }
    };
  }

  attachTransferChannel(channel) {
    if (!this.onTransferMessage || this.transferChannel || this.closed) {
      channel.close();
      return;
    }
    this.transferChannel = channel;
    const update = () => {
      if (!this.closed) this.onTransferReady?.(channel.readyState === 'open');
    };
    channel.onopen = channel.onclose = update;
    channel.onerror = () => {
      if (!this.closed) this.onError(new Error('File transfer channel failed'));
    };
    channel.onmessage = event => {
      if (this.closed) return;
      try {
        this.onTransferMessage(JSON.parse(event.data));
      } catch (error) {
        this.onError(error);
      }
    };
    update();
  }

  async startAsHost(localStream, { enableTransfer = false, profile = videoProfile('balanced', false) } = {}) {
    this.profile = profile;
    for (const track of localStream.getVideoTracks()) {
      if ('contentHint' in track) {
        track.contentHint = profile.motion ? 'motion' : 'detail';
      }
      this.pc.addTrack(track, localStream);
    }
    const channel = this.pc.createDataChannel('input', { ordered: true });
    this.attachDataChannel(channel);

    if (enableTransfer) {
      const transfer = this.pc.createDataChannel('transfer', { ordered: true });
      this.attachTransferChannel(transfer);
    }

    const offer = await this.pc.createOffer();
    await this.pc.setLocalDescription(offer);
    this.signaling.send('webrtc.offer', {
      sessionId: this.sessionId,
      sdp: this.pc.localDescription.sdp,
    });
  }

  async applyQualityPreset() {
    if (this.closed || this.role !== 'host') return;
    const cfg = this.profile;
    for (const sender of this.pc.getSenders()) {
      if (sender.track?.kind !== 'video') continue;
      const params = sender.getParameters();
      if (!params.encodings || !params.encodings.length) params.encodings = [{}];
      params.encodings[0].maxBitrate = cfg.maxBitrate;
      params.encodings[0].maxFramerate = cfg.maxFramerate;
      if (cfg.motion) params.degradationPreference = 'maintain-framerate';
      await sender.setParameters(params).catch(error => console.warn('Video profile', error));
    }
  }

  async attemptIceRestart() {
    if (this.closed || this.iceRestartInFlight || this.role !== 'host') return;
    this.iceRestartInFlight = true;
    try {
      this.pc.restartIce?.();
      const offer = await this.pc.createOffer({ iceRestart: true });
      await this.pc.setLocalDescription(offer);
      this.signaling.send('webrtc.offer', {
        sessionId: this.sessionId,
        sdp: this.pc.localDescription.sdp,
      });
    } finally {
      this.iceRestartInFlight = false;
    }
  }

  async handleOffer(payload) {
    if (payload.sessionId !== this.sessionId || this.closed) return;
    await this.pc.setRemoteDescription({ type: 'offer', sdp: payload.sdp });
    for (const candidate of this.pendingCandidates.splice(0)) {
      await this.pc.addIceCandidate(candidate);
    }
    if (this.macViewer) preferH264(this.pc);
    const answer = await this.pc.createAnswer();
    await this.pc.setLocalDescription(answer);
    this.signaling.send('webrtc.answer', {
      sessionId: this.sessionId,
      sdp: this.pc.localDescription.sdp,
    });
  }

  async handleAnswer(payload) {
    if (payload.sessionId !== this.sessionId || this.closed) return;
    await this.pc.setRemoteDescription({ type: 'answer', sdp: payload.sdp });
    await this.applyQualityPreset();
    for (const candidate of this.pendingCandidates.splice(0)) {
      await this.pc.addIceCandidate(candidate);
    }
  }

  async handleIceCandidate(payload) {
    if (payload.sessionId !== this.sessionId || this.closed) return;
    const candidate = {
      candidate: payload.candidate,
      sdpMid: payload.sdpMid,
      sdpMLineIndex: payload.sdpMLineIndex,
    };
    if (this.pc.remoteDescription) {
      await this.pc.addIceCandidate(candidate);
    } else {
      this.pendingCandidates.push(candidate);
    }
  }

  sendInput(event) {
    if (this.dataChannel?.readyState === 'open') {
      this.dataChannel.send(JSON.stringify(event));
    }
  }

  async pollStats() {
    if (this.closed || !this.onStats || this.pc.connectionState !== 'connected') return;
    try {
      const report = await this.pc.getStats();
      let rttMs = null;
      let fps = null;
      let captureFps, limitation, bufferMs, decodeMs, codec, lost;
      let width = null;
      let height = null;
      let bytes = null;

      for (const stat of report.values()) {
        if (stat.type === 'media-source' && stat.kind === 'video' && Number.isFinite(stat.framesPerSecond)) {
          captureFps = Math.round(stat.framesPerSecond);
        }
        if (stat.type === 'candidate-pair' && stat.state === 'succeeded' && typeof stat.currentRoundTripTime === 'number') {
          rttMs = Math.round(stat.currentRoundTripTime * 1000);
        } else if (
          (this.role === 'controller' && stat.type === 'inbound-rtp' && stat.kind === 'video') ||
          (this.role === 'host' && stat.type === 'outbound-rtp' && stat.kind === 'video')
        ) {
          if (stat.type === 'inbound-rtp') {
            codec = report.get(stat.codecId)?.mimeType?.split('/')[1];
            const prev = this.lastInbound;
            if (prev && prev.id === stat.id) {
              lost = stat.packetsLost - prev.packetsLost;
              const emitted = stat.jitterBufferEmittedCount - prev.jitterBufferEmittedCount;
              const decoded = stat.framesDecoded - prev.framesDecoded;
              if (emitted > 0) bufferMs = Math.round(1000 * (stat.jitterBufferDelay - prev.jitterBufferDelay) / emitted);
              if (decoded > 0) decodeMs = Math.round(1000 * (stat.totalDecodeTime - prev.totalDecodeTime) / decoded);
            }
            this.lastInbound = stat;
          }
          fps = typeof stat.framesPerSecond === 'number' ? Math.round(stat.framesPerSecond) : null;
          if (stat.qualityLimitationReason !== 'none') limitation = stat.qualityLimitationReason;
          width = stat.frameWidth || null;
          height = stat.frameHeight || null;
          bytes = this.role === 'controller' ? stat.bytesReceived : stat.bytesSent;
        }
      }

      const now = performance.now();
      let mbps = null;
      if (typeof bytes === 'number' && this.lastStatsTs > 0 && now > this.lastStatsTs) {
        const dtSec = (now - this.lastStatsTs) / 1000;
        mbps = Number((((bytes - this.lastBytes) * 8) / (dtSec * 1_000_000)).toFixed(2));
      }
      if (typeof bytes === 'number') {
        this.lastBytes = bytes;
        this.lastStatsTs = now;
      }

      this.onStats({ codec, lost, bufferMs, decodeMs, captureFps, limitation, rttMs, fps, width, height, mbps });
    } catch {
      // Ignore transient stats errors
    }
  }

  close() {
    this.closed = true;
    clearInterval(this.statsTimer);
    for (const [type, fn] of this.handlers) {
      this.signaling.off(type, fn);
    }
    this.dataChannel?.close();
    this.transferChannel?.close();
    this.pc.close();
  }
}
