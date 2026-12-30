import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { generateKeyPairSync, sign } from 'node:crypto';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { WebSocket } from 'ws';
import { loadConfig } from '../src/config.js';
import { createRemoteServer } from '../src/server.js';
import { formatAddress, normalizeAddress } from '../src/registry.js';

async function startTestServer(extraEnv = {}) {
  const config = loadConfig({ PORT: '0', HOST: '127.0.0.1', ...extraEnv });
  const srv = createRemoteServer(config);
  srv.httpServer.listen(0, '127.0.0.1');
  await once(srv.httpServer, 'listening');
  const { port } = srv.httpServer.address();
  return { ...srv, port, baseUrl: `http://127.0.0.1:${port}`, wsUrl: `ws://127.0.0.1:${port}/ws` };
}

function connectWs(wsUrl) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(wsUrl);
    const queue = [];
    const waiters = [];

    ws.on('message', data => {
      const msg = JSON.parse(data.toString());
      if (waiters.length) {
        const next = waiters.shift();
        next(msg);
      } else {
        queue.push(msg);
      }
    });

    ws.nextMessage = () => {
      if (queue.length) return Promise.resolve(queue.shift());
      return new Promise(res => waiters.push(res));
    };

    ws.rpc = (type, payload = {}, requestId = `${Date.now()}-${Math.random()}`) => {
      ws.send(JSON.stringify({ version: 1, type, payload, requestId }));
      return ws.nextMessage();
    };

    ws.once('open', async () => {
      const challenge = await ws.nextMessage();
      ws.authNonce = challenge?.payload?.nonce || null;
      resolve(ws);
    });
    ws.once('error', reject);
  });
}

function makeTestIdentity() {
  const { publicKey, privateKey } = generateKeyPairSync('ed25519', {
    publicKeyEncoding: { type: 'spki', format: 'pem' },
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
  });
  return {
    publicKey,
    signNonce: nonce => sign(null, Buffer.from(nonce, 'utf8'), privateKey).toString('base64'),
  };
}

test('address normalization and formatting', () => {
  assert.equal(normalizeAddress('482 719 305'), '482719305');
  assert.equal(normalizeAddress('482-719-305'), '482719305');
  assert.equal(normalizeAddress('12345'), null);
  assert.equal(formatAddress('482719305'), '482 719 305');
});

test('HTTP health endpoint and client static files', async t => {
  const srv = await startTestServer();
  t.after(() => srv.close());

  const healthRes = await fetch(`${srv.baseUrl}/health`);
  assert.equal(healthRes.status, 200);
  const health = await healthRes.json();
  assert.equal(health.status, 'ok');
  assert.equal(health.service, 'maia-remote');

  const htmlRes = await fetch(`${srv.baseUrl}/`);
  assert.equal(htmlRes.status, 200);
  const html = await htmlRes.text();
  assert.match(html, /Maia Remote/);
});

test('Ed25519 challenge-response rejects invalid signatures', async t => {
  const srv = await startTestServer();
  t.after(() => srv.close());

  const ws = await connectWs(srv.wsUrl);
  t.after(() => ws.close());

  const id = makeTestIdentity();
  const badRes = await ws.rpc('device.register', {
    displayName: 'Spoofed-Host',
    platform: 'linux',
    mode: 'host',
    publicKey: id.publicKey,
    signature: Buffer.from('invalid-signature').toString('base64'),
  });
  assert.equal(badRes.type, 'error');
  assert.equal(badRes.payload.code, 401);
});

test('session authorization and WebRTC signaling flow', async t => {
  const srv = await startTestServer();
  t.after(() => srv.close());

  const hostWs = await connectWs(srv.wsUrl);
  const ctrlWs = await connectWs(srv.wsUrl);
  t.after(() => {
    hostWs.close();
    ctrlWs.close();
  });

  const hostId = makeTestIdentity();
  const hostReg = await hostWs.rpc('device.register', {
    displayName: 'Host-PC',
    platform: 'linux',
    mode: 'host',
    publicKey: hostId.publicKey,
    signature: hostId.signNonce(hostWs.authNonce),
  });
  assert.equal(hostReg.type, 'device.registered');
  assert.equal(hostReg.payload.verified, true);
  assert.match(hostReg.payload.address, /^\d{9}$/);

  const ctrlReg = await ctrlWs.rpc('device.register', {
    displayName: 'Tech-Web',
    platform: 'web',
    mode: 'controller',
  });
  assert.equal(ctrlReg.type, 'device.registered');
  assert.equal(ctrlReg.payload.verified, false);

  const reqRes = await ctrlWs.rpc('session.request', {
    targetAddress: hostReg.payload.formattedAddress,
    permissions: { viewScreen: true, controlInput: true },
  });
  assert.equal(reqRes.type, 'session.pending');
  const sessionId = reqRes.payload.sessionId;

  const incoming = await hostWs.nextMessage();
  assert.equal(incoming.type, 'session.incoming');
  assert.equal(incoming.payload.sessionId, sessionId);

  const other = await connectWs(srv.wsUrl);
  t.after(() => other.close());
  await other.rpc('device.register', { displayName: 'Second', mode: 'controller' });
  const trySecond = () => other.rpc('session.request', { targetAddress: hostReg.payload.address });
  assert.equal((await trySecond()).payload.code, 409);

  // Security check: WebRTC signaling must be rejected before host authorizes session
  const prematureOffer = await hostWs.rpc('webrtc.offer', {
    sessionId,
    sdp: 'v=0\r\no=- 1 1 IN IP4 127.0.0.1\r\n',
  });
  assert.equal(prematureOffer.type, 'error');
  assert.equal(prematureOffer.payload.code, 403);

  // Host accepts
  const authRes = await hostWs.rpc('session.authorize', {
    sessionId,
    accepted: true,
    permissions: { viewScreen: true, controlInput: true },
  });
  assert.equal(authRes.type, 'session.started');

  const accepted = await ctrlWs.nextMessage();
  assert.equal(accepted.type, 'session.accepted');
  assert.equal(accepted.payload.sessionId, sessionId);

  assert.equal((await trySecond()).payload.code, 409);
  other.close();
  await once(other, 'close');

  // Now WebRTC offer relays cleanly
  hostWs.send(
    JSON.stringify({
      version: 1,
      type: 'webrtc.offer',
      payload: { sessionId, sdp: 'v=0\r\no=- 1 1 IN IP4 127.0.0.1\r\n' },
    })
  );
  const relayedOffer = await ctrlWs.nextMessage();
  assert.equal(relayedOffer.type, 'webrtc.offer');
  assert.equal(relayedOffer.payload.sessionId, sessionId);

  // Explicit session end notifies peer
  const endRes = await ctrlWs.rpc('session.end', { sessionId });
  assert.equal(endRes.type, 'session.closed');
  const hostClosed = await hostWs.nextMessage();
  assert.equal(hostClosed.type, 'session.closed');
  assert.equal(hostClosed.payload.sessionId, sessionId);
  const retry = await ctrlWs.rpc('session.request', { targetAddress: hostReg.payload.address });
  assert.equal(retry.type, 'session.pending');
  assert.equal((await hostWs.nextMessage()).payload.sessionId, retry.payload.sessionId);
});

test('host declining session notifies controller', async t => {
  const srv = await startTestServer();
  t.after(() => srv.close());

  const hostWs = await connectWs(srv.wsUrl);
  const ctrlWs = await connectWs(srv.wsUrl);
  t.after(() => {
    hostWs.close();
    ctrlWs.close();
  });

  const hostId = makeTestIdentity();
  const hostReg = await hostWs.rpc('device.register', {
    displayName: 'Host-Mac',
    platform: 'darwin',
    mode: 'host',
    publicKey: hostId.publicKey,
    signature: hostId.signNonce(hostWs.authNonce),
  });
  await ctrlWs.rpc('device.register', {
    displayName: 'Tech-Win',
    platform: 'win32',
    mode: 'controller',
  });

  await ctrlWs.rpc('session.request', {
    targetAddress: hostReg.payload.address,
  });
  const incoming = await hostWs.nextMessage();

  const declineRes = await hostWs.rpc('session.authorize', {
    sessionId: incoming.payload.sessionId,
    accepted: false,
    reason: 'Busy right now',
  });
  assert.equal(declineRes.type, 'session.closed');

  const rejected = await ctrlWs.nextMessage();
  assert.equal(rejected.type, 'session.rejected');
  assert.equal(rejected.payload.reason, 'Busy right now');
});

test('session.request rate limiting and persistent audit log', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'maia-remote-test-'));
  const auditPath = join(dir, 'audit.jsonl');
  t.after(() => rm(dir, { recursive: true, force: true }));

  const srv = await startTestServer({
    SESSION_REQUEST_LIMIT: '2',
    AUDIT_LOG_PATH: auditPath,
  });
  t.after(() => srv.close());

  const ctrlWs = await connectWs(srv.wsUrl);
  t.after(() => ctrlWs.close());

  await ctrlWs.rpc('device.register', {
    displayName: 'RateTest-Ctrl',
    platform: 'linux',
    mode: 'controller',
  });

  const r1 = await ctrlWs.rpc('session.request', { targetAddress: '999999999' });
  assert.equal(r1.type, 'error');
  assert.equal(r1.payload.code, 404);

  const r2 = await ctrlWs.rpc('session.request', { targetAddress: '999999998' });
  assert.equal(r2.type, 'error');
  assert.equal(r2.payload.code, 404);

  const r3 = await ctrlWs.rpc('session.request', { targetAddress: '999999997' });
  assert.equal(r3.type, 'error');
  assert.equal(r3.payload.code, 429);

  // Allow async appendFile to flush
  await new Promise(res => setTimeout(res, 50));
  const raw = await readFile(auditPath, 'utf8');
  const lines = raw.trim().split('\n').map(l => JSON.parse(l));
  assert.ok(lines.some(e => e.event === 'device.registered'));
  assert.ok(lines.some(e => e.event === 'session.rate_limited'));
});

test('desktop LocalAuditLogger writes structured JSONL entries', async t => {
  const { createRequire } = await import('node:module');
  const require = createRequire(import.meta.url);
  const { LocalAuditLogger } = require('../../desktop/src/local-audit.js');

  const dir = await mkdtemp(join(tmpdir(), 'maia-remote-local-audit-'));
  t.after(() => rm(dir, { recursive: true, force: true }));

  const audit = new LocalAuditLogger(dir);
  audit.record('session.started', { sessionId: 's-1', controllerAddress: '482 719 305' });

  const raw = await readFile(join(dir, 'audit.jsonl'), 'utf8');
  const entry = JSON.parse(raw.trim());
  assert.equal(entry.event, 'session.started');
  assert.equal(entry.sessionId, 's-1');
  assert.equal(entry.controllerAddress, '482 719 305');
  assert.ok(entry.ts);
});

test('admin/status requires Bearer token and webhook emits session events', async t => {
  const { createServer } = await import('node:http');
  const receivedEvents = [];
  const hookServer = createServer((req, res) => {
    let body = '';
    req.on('data', chunk => {
      body += chunk;
    });
    req.on('end', () => {
      receivedEvents.push({
        secret: req.headers['x-maia-webhook-secret'],
        data: JSON.parse(body),
      });
      res.writeHead(200).end('ok');
    });
  });
  hookServer.listen(0, '127.0.0.1');
  await once(hookServer, 'listening');
  const hookPort = hookServer.address().port;
  t.after(() => hookServer.close());

  const srv = await startTestServer({
    ADMIN_TOKEN: 'secret-admin-token',
    WEBHOOK_URL: `http://127.0.0.1:${hookPort}/hook`,
    WEBHOOK_SECRET: 'hook-secret',
  });
  t.after(() => srv.close());

  const unauthRes = await fetch(`${srv.baseUrl}/admin/status`);
  assert.equal(unauthRes.status, 401);

  const hostWs = await connectWs(srv.wsUrl);
  const ctrlWs = await connectWs(srv.wsUrl);
  t.after(() => {
    hostWs.close();
    ctrlWs.close();
  });

  const hostId = makeTestIdentity();
  const hostReg = await hostWs.rpc('device.register', {
    displayName: 'Hook-Host',
    platform: 'linux',
    mode: 'host',
    publicKey: hostId.publicKey,
    signature: hostId.signNonce(hostWs.authNonce),
  });
  await ctrlWs.rpc('device.register', {
    displayName: 'Hook-Ctrl',
    platform: 'web',
    mode: 'controller',
  });

  const adminRes = await fetch(`${srv.baseUrl}/admin/status`, {
    headers: { Authorization: 'Bearer secret-admin-token' },
  });
  assert.equal(adminRes.status, 200);
  const adminJson = await adminRes.json();
  assert.equal(adminJson.onlineDevices, 2);
  assert.equal(adminJson.devices.length, 2);

  await ctrlWs.rpc('session.request', { targetAddress: hostReg.payload.address });
  const incoming = await hostWs.nextMessage();
  await hostWs.rpc('session.authorize', {
    sessionId: incoming.payload.sessionId,
    accepted: true,
    permissions: { viewScreen: true, controlInput: true },
  });

  await new Promise(res => setTimeout(res, 60));
  assert.ok(receivedEvents.some(e => e.secret === 'hook-secret' && e.data.event === 'session.started'));
});

test('desktop TrustedPeersStore enforces opt-in unattended access policy', async t => {
  const { createRequire } = await import('node:module');
  const require = createRequire(import.meta.url);
  const { TrustedPeersStore } = require('../../desktop/src/trusted-peers.js');

  const dir = await mkdtemp(join(tmpdir(), 'maia-remote-trusted-'));
  t.after(() => rm(dir, { recursive: true, force: true }));

  const store = new TrustedPeersStore(dir);
  assert.equal(store.load().unattendedEnabled, false);

  store.trustPeer({
    fingerprint: 'abcd1234ef567890',
    displayName: 'Tech-Laptop',
    permissions: { viewScreen: true, controlInput: true, transferFiles: false },
  });

  // Must remain disabled until explicitly enabled by host user
  assert.equal(store.findTrustedPeer('abcd1234ef567890'), null);

  store.setUnattendedEnabled(true);
  const found = store.findTrustedPeer('abcd1234ef567890');
  assert.ok(found);
  assert.equal(found.displayName, 'Tech-Laptop');
  assert.equal(found.permissions.controlInput, true);

  store.clearAll();
  assert.equal(store.load().unattendedEnabled, false);
  assert.equal(store.load().peers.length, 0);
});

test('web controller using Web Crypto Ed25519 identity is verified and trusted-eligible on host', async t => {
  const srv = await startTestServer();
  t.after(() => srv.close());

  const hostWs = await connectWs(srv.wsUrl);
  const webWs = await connectWs(srv.wsUrl);
  t.after(() => {
    hostWs.close();
    webWs.close();
  });

  const hostId = makeTestIdentity();
  const hostReg = await hostWs.rpc('device.register', {
    displayName: 'Host-PC',
    platform: 'linux',
    mode: 'host',
    publicKey: hostId.publicKey,
    signature: hostId.signNonce(hostWs.authNonce),
  });

  const { loadOrCreateWebIdentity, signWebChallenge } = await import('../../client/js/web-identity.js');
  const webId = await loadOrCreateWebIdentity('Chrome (Linux)');
  const webSig = await signWebChallenge(webWs.authNonce);
  const webReg = await webWs.rpc('device.register', {
    displayName: webId.displayName,
    platform: 'web',
    mode: 'controller',
    publicKey: webId.publicKey,
    signature: webSig,
  });
  assert.equal(webReg.type, 'device.registered');
  assert.equal(webReg.payload.verified, true);

  await webWs.rpc('session.request', {
    targetAddress: hostReg.payload.address,
    permissions: { viewScreen: true, controlInput: true, transferFiles: true },
  });
  const incoming = await hostWs.nextMessage();
  assert.equal(incoming.type, 'session.incoming');
  assert.equal(incoming.payload.controllerVerified, true);
  assert.equal(incoming.payload.controllerFingerprint, webId.fingerprint);
  assert.equal(incoming.payload.controllerName, 'Chrome (Linux)');
});
