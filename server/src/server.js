import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { randomBytes, createHash, createPublicKey, verify } from 'node:crypto';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { resolve, extname, sep } from 'node:path';
import { WebSocketServer, WebSocket } from 'ws';
import defaultConfig from './config.js';
import logger from './logger.js';
import { DeviceRegistry } from './registry.js';
import { AuditLogger } from './audit.js';
import { WebhookNotifier } from './webhook.js';

const CLIENT_ROOT = resolve(fileURLToPath(new URL('../../client/', import.meta.url)));

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.json': 'application/json; charset=utf-8',
};

function send(ws, type, payload = {}, requestId) {
  if (ws && ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify({ version: 1, type, payload, requestId }));
  }
}

export function createRemoteServer(config = defaultConfig) {
  const registry = new DeviceRegistry();
  const audit = new AuditLogger(config.auditLogPath);
  const webhook = new WebhookNotifier(config.webhookUrl, config.webhookSecret);
  const startedAt = Date.now();
  const sessionRateByIp = new Map();

  function checkSessionRequestRate(ip) {
    const now = Date.now();
    const limit = config.sessionRequestLimit || 10;
    const windowMs = config.sessionRequestWindowMs || 60000;
    const entry = sessionRateByIp.get(ip);
    if (!entry || now - entry.windowStart >= windowMs) {
      sessionRateByIp.set(ip, { count: 1, windowStart: now });
      return true;
    }
    if (entry.count >= limit) return false;
    entry.count += 1;
    return true;
  }

  const httpServer = createServer(async (req, res) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'no-store');

    try {
      const url = new URL(req.url, 'http://localhost');
      const pathname = decodeURIComponent(url.pathname);

      if (!['GET', 'HEAD'].includes(req.method)) {
        res.writeHead(405, { Allow: 'GET, HEAD' }).end();
        return;
      }

      if (config.basePath !== '/' && pathname === config.basePath.slice(0, -1)) {
        res.writeHead(308, { Location: config.basePath + url.search }).end();
        return;
      }

      if (!pathname.startsWith(config.basePath)) {
        res.writeHead(404).end();
        return;
      }

      const relative = pathname.slice(config.basePath.length);
      if (relative === 'health') {
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        res.end(
          req.method === 'HEAD'
            ? undefined
            : JSON.stringify({
                status: 'ok',
                service: 'maia-remote',
                onlineDevices: registry.byAddress.size,
                activeSessions: registry.sessions.size,
              })
        );
        return;
      }

      if (relative === 'admin/status') {
        if (!config.adminToken) {
          res.writeHead(404).end();
          return;
        }
        const auth = req.headers.authorization || '';
        if (auth !== `Bearer ${config.adminToken}`) {
          res.writeHead(401, { 'Content-Type': 'application/json; charset=utf-8' }).end(
            JSON.stringify({ error: 'Unauthorized' })
          );
          return;
        }
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        res.end(
          req.method === 'HEAD'
            ? undefined
            : JSON.stringify({
                status: 'ok',
                uptimeSec: Math.floor((Date.now() - startedAt) / 1000),
                onlineDevices: registry.byAddress.size,
                activeSessions: registry.sessions.size,
                devices: [...registry.byAddress.values()].map(d => ({
                  address: d.formattedAddress,
                  displayName: d.displayName,
                  platform: d.platform,
                  mode: d.mode,
                  verified: Boolean(d.publicKey),
                  connectedAt: d.connectedAt,
                })),
              })
        );
        return;
      }

      const filePath = resolve(CLIENT_ROOT, relative || 'index.html');
      const ext = extname(filePath);
      if (!filePath.startsWith(CLIENT_ROOT + sep) || !MIME_TYPES[ext]) {
        res.writeHead(404).end();
        return;
      }

      const contents = await readFile(filePath);
      res.setHeader('Content-Type', MIME_TYPES[ext]);
      res.end(req.method === 'HEAD' ? undefined : contents);
    } catch (error) {
      res.writeHead(error instanceof URIError ? 400 : 404).end();
    }
  });

  const wss = new WebSocketServer({ noServer: true, maxPayload: config.maxMessageBytes });

  httpServer.on('upgrade', (req, socket, head) => {
    const pathname = new URL(req.url, 'http://localhost').pathname;
    if (
      pathname !== `${config.basePath}ws` ||
      (config.allowedOrigins.length && !config.allowedOrigins.includes(req.headers.origin))
    ) {
      socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n');
      return;
    }
    wss.handleUpgrade(req, socket, head, ws => {
      ws.remoteIp = req.headers['x-forwarded-for']?.split(',')[0]?.trim() || req.socket.remoteAddress || 'unknown';
      wss.emit('connection', ws);
    });
  });

  function findPeerSocket(session, senderDevice) {
    const peerId = session.controllerId === senderDevice.id ? session.hostId : session.controllerId;
    for (const dev of registry.bySocket.values()) {
      if (dev.id === peerId) return dev.ws;
    }
    return null;
  }

  wss.on('connection', ws => {
    let tokens = config.rateLimitTokens;
    let lastRefill = Date.now();
    const authNonce = randomBytes(24).toString('hex');
    ws.isAlive = true;

    send(ws, 'auth.challenge', { nonce: authNonce });

    ws.on('pong', () => {
      ws.isAlive = true;
    });
    ws.on('error', error => logger.error('WebSocket error:', error.message));

    ws.on('message', (data, isBinary) => {
      let requestId;
      const fail = (code, message) => send(ws, 'error', { code, message }, requestId);

      try {
        if (Date.now() - lastRefill >= config.rateLimitInterval) {
          tokens = config.rateLimitTokens;
          lastRefill = Date.now();
        }
        if (--tokens < 0) {
          fail(429, 'Rate limit exceeded');
          return;
        }

        const msg = isBinary ? null : JSON.parse(data.toString());
        if (
          !msg ||
          typeof msg !== 'object' ||
          msg.version !== 1 ||
          typeof msg.type !== 'string' ||
          !msg.payload ||
          typeof msg.payload !== 'object' ||
          Array.isArray(msg.payload)
        ) {
          fail(400, 'Invalid message format');
          return;
        }

        requestId = typeof msg.requestId === 'string' ? msg.requestId : undefined;
        const { type, payload } = msg;

        if (type === 'ping') {
          send(ws, 'pong', {}, requestId);
          return;
        }

        if (type === 'device.register') {
          if (typeof payload.displayName !== 'string' || !payload.displayName.trim()) {
            fail(400, 'Invalid displayName');
            return;
          }
          let verified = false;
          if (payload.publicKey) {
            if (typeof payload.publicKey !== 'string' || typeof payload.signature !== 'string') {
              fail(401, 'Device signature required for cryptographic identity');
              return;
            }
            try {
              const keyObj = createPublicKey(payload.publicKey);
              const ok = verify(null, Buffer.from(authNonce, 'utf8'), keyObj, Buffer.from(payload.signature, 'base64'));
              if (!ok) {
                audit.record('auth.failed', { ip: ws.remoteIp, reason: 'invalid_signature' });
                fail(401, 'Invalid device signature');
                return;
              }
              verified = true;
            } catch {
              fail(401, 'Invalid public key or signature');
              return;
            }
          }
          const device = registry.register({
            ws,
            displayName: payload.displayName,
            platform: payload.platform,
            mode: payload.mode,
            publicKey: verified ? payload.publicKey : null,
          });
          audit.record('device.registered', {
            deviceId: device.id,
            address: device.address,
            mode: device.mode,
            platform: device.platform,
            verified,
            ip: ws.remoteIp,
          });
          send(
            ws,
            'device.registered',
            {
              deviceId: device.id,
              address: device.address,
              formattedAddress: device.formattedAddress,
              verified,
              rtcConfig: config.rtcConfig,
            },
            requestId
          );
          return;
        }

        const sender = registry.getBySocket(ws);
        if (!sender) {
          fail(403, 'Register device first');
          return;
        }

        if (type === 'session.request') {
          if (!checkSessionRequestRate(ws.remoteIp || sender.id)) {
            audit.record('session.rate_limited', { senderId: sender.id, ip: ws.remoteIp });
            fail(429, 'Too many session requests. Please wait before retrying.');
            return;
          }
          const host = registry.getByAddress(payload.targetAddress);
          if (!host) {
            fail(404, 'Remote device not found or offline');
            return;
          }
          if (host.id === sender.id) {
            fail(400, 'Cannot connect to self');
            return;
          }
          if (host.mode !== 'host') {
            fail(409, 'Target device is not accepting incoming host connections');
            return;
          }

          // Reserve both peers before notifying the host, including during consent.
          if (registry.isBusy(host.id) || registry.isBusy(sender.id)) {
            fail(409, 'Device busy. Wait for the current session to end.');
            return;
          }

          const session = registry.createSession({
            controller: sender,
            host,
            permissions: payload.permissions,
          });

          audit.record('session.requested', {
            sessionId: session.id,
            controllerId: sender.id,
            hostId: host.id,
            ip: ws.remoteIp,
          });

          send(
            ws,
            'session.pending',
            {
              sessionId: session.id,
              hostAddress: host.formattedAddress,
              hostName: host.displayName,
            },
            requestId
          );

          const controllerFingerprint = sender.publicKey
            ? createHash('sha256').update(sender.publicKey).digest('hex').slice(0, 16)
            : null;

          send(host.ws, 'session.incoming', {
            sessionId: session.id,
            controllerId: sender.id,
            controllerAddress: sender.formattedAddress,
            controllerName: sender.displayName,
            controllerPlatform: sender.platform,
            controllerVerified: Boolean(sender.publicKey),
            controllerFingerprint,
            requestedPermissions: session.requestedPermissions,
          });
          return;
        }

        if (type === 'session.authorize') {
          const session = registry.getSession(payload.sessionId);
          if (!session || session.hostId !== sender.id || session.state !== 'pending') {
            fail(404, 'Pending session not found');
            return;
          }

          const controllerWs = findPeerSocket(session, sender);
          if (!payload.accepted) {
            audit.record('session.rejected', {
              sessionId: session.id,
              hostId: sender.id,
              controllerId: session.controllerId,
            });
            webhook.emit('session.rejected', {
              sessionId: session.id,
              hostAddress: session.hostAddress,
              controllerAddress: session.controllerAddress,
            });
            registry.closeSession(session.id);
            if (controllerWs) {
              send(controllerWs, 'session.rejected', {
                sessionId: session.id,
                reason: typeof payload.reason === 'string' ? payload.reason : 'Declined by host user',
              });
            }
            send(ws, 'session.closed', { sessionId: session.id }, requestId);
            return;
          }

          session.state = 'active';
          session.grantedPermissions = {
            viewScreen: Boolean(payload.permissions?.viewScreen ?? session.requestedPermissions.viewScreen),
            controlInput: Boolean(payload.permissions?.controlInput ?? session.requestedPermissions.controlInput),
            transferFiles: Boolean(payload.permissions?.transferFiles ?? false),
          };

          audit.record('session.started', {
            sessionId: session.id,
            hostId: sender.id,
            controllerId: session.controllerId,
            permissions: session.grantedPermissions,
          });
          webhook.emit('session.started', {
            sessionId: session.id,
            hostAddress: session.hostAddress,
            controllerAddress: session.controllerAddress,
            permissions: session.grantedPermissions,
          });

          send(
            ws,
            'session.started',
            {
              sessionId: session.id,
              role: 'host',
              permissions: session.grantedPermissions,
            },
            requestId
          );

          if (controllerWs) {
            send(controllerWs, 'session.accepted', {
              sessionId: session.id,
              role: 'controller',
              permissions: session.grantedPermissions,
              rtcConfig: config.rtcConfig,
            });
          }
          return;
        }

        if (type === 'session.end') {
          const session = registry.getSession(payload.sessionId);
          if (!session || (session.controllerId !== sender.id && session.hostId !== sender.id)) {
            fail(404, 'Session not found');
            return;
          }
          const peerWs = findPeerSocket(session, sender);
          audit.record('session.ended', {
            sessionId: session.id,
            endedBy: sender.id,
          });
          webhook.emit('session.ended', {
            sessionId: session.id,
            endedBy: sender.id,
          });
          registry.closeSession(session.id);
          send(ws, 'session.closed', { sessionId: session.id }, requestId);
          if (peerWs) {
            send(peerWs, 'session.closed', { sessionId: session.id, endedBy: sender.id });
          }
          return;
        }

        if (['webrtc.offer', 'webrtc.answer', 'webrtc.iceCandidate'].includes(type)) {
          const session = registry.getSession(payload.sessionId);
          if (!session || session.state !== 'active') {
            fail(403, 'Active authorized session required for WebRTC signaling');
            return;
          }
          if (session.controllerId !== sender.id && session.hostId !== sender.id) {
            fail(403, 'Not a participant of this session');
            return;
          }

          const peerWs = findPeerSocket(session, sender);
          if (!peerWs) {
            fail(404, 'Peer disconnected');
            return;
          }

          let forwarded;
          if (type === 'webrtc.iceCandidate') {
            if (
              typeof payload.candidate !== 'string' ||
              payload.candidate.length > 4096 ||
              !(payload.sdpMid == null || typeof payload.sdpMid === 'string') ||
              !(payload.sdpMLineIndex == null || (Number.isInteger(payload.sdpMLineIndex) && payload.sdpMLineIndex >= 0))
            ) {
              fail(400, 'Invalid ICE candidate');
              return;
            }
            forwarded = {
              sessionId: session.id,
              candidate: payload.candidate,
              sdpMid: payload.sdpMid,
              sdpMLineIndex: payload.sdpMLineIndex,
            };
          } else {
            if (typeof payload.sdp !== 'string' || !payload.sdp.startsWith('v=0')) {
              fail(400, 'Invalid SDP');
              return;
            }
            forwarded = {
              sessionId: session.id,
              sdp: payload.sdp,
            };
          }

          send(peerWs, type, forwarded);
          return;
        }

        fail(400, 'Unknown message type');
      } catch {
        fail(400, 'Invalid message');
      }
    });

    ws.on('close', () => {
      const { device, closedSessions } = registry.unregister(ws);
      if (!device) return;
      for (const session of closedSessions) {
        const peerId = session.controllerId === device.id ? session.hostId : session.controllerId;
        for (const peer of registry.bySocket.values()) {
          if (peer.id === peerId) {
            send(peer.ws, 'session.closed', {
              sessionId: session.id,
              endedBy: device.id,
              reason: 'Peer disconnected',
            });
          }
        }
      }
    });
  });

  const heartbeat = setInterval(() => {
    for (const ws of wss.clients) {
      if (!ws.isAlive) {
        ws.terminate();
        continue;
      }
      ws.isAlive = false;
      ws.ping();
    }
  }, 30000);

  function close() {
    clearInterval(heartbeat);
    for (const ws of wss.clients) ws.terminate();
    wss.close();
    return new Promise(resolveClose => httpServer.close(() => resolveClose()));
  }

  return { httpServer, wss, registry, close };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { httpServer, close } = createRemoteServer(defaultConfig);
  httpServer.on('error', error => {
    logger.error('HTTP server failed:', error.message);
    process.exitCode = 1;
  });
  httpServer.listen(defaultConfig.port, defaultConfig.host, () => {
    logger.info(`Maia Remote signaling listening on http://${defaultConfig.host}:${defaultConfig.port}${defaultConfig.basePath}`);
  });
  process.once('SIGTERM', () => close());
  process.once('SIGINT', () => close());
}
