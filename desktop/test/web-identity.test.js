const test = require('node:test');
const assert = require('node:assert/strict');
const { createHash, createPublicKey, verify } = require('node:crypto');

test('web Ed25519 identity generates SPKI PEM and challenge signatures verified by Node server', async () => {
  const { loadOrCreateWebIdentity, signWebChallenge, resetWebIdentity } = await import('../../client/js/web-identity.js');

  const id1 = await loadOrCreateWebIdentity('Browser QA');
  assert.equal(id1.displayName, 'Browser QA');
  assert(id1.publicKey, 'expected SPKI PEM publicKey');
  assert(id1.publicKey.startsWith('-----BEGIN PUBLIC KEY-----\n'));
  assert(id1.publicKey.endsWith('-----END PUBLIC KEY-----\n'));

  const expectedFingerprint = createHash('sha256').update(id1.publicKey).digest('hex').slice(0, 16);
  assert.equal(id1.fingerprint, expectedFingerprint);

  const nonce = 'test-auth-challenge-nonce-123456';
  const signature = await signWebChallenge(nonce);
  assert(typeof signature === 'string' && signature.length > 0);

  // Exact verification performed by server/src/server.js
  const keyObj = createPublicKey(id1.publicKey);
  const ok = verify(null, Buffer.from(nonce, 'utf8'), keyObj, Buffer.from(signature, 'base64'));
  assert.equal(ok, true);

  // Resetting identity produces a distinct keypair and fingerprint
  const id2 = await resetWebIdentity('Browser QA');
  assert.notEqual(id2.publicKey, id1.publicKey);
  assert.notEqual(id2.fingerprint, id1.fingerprint);
});
