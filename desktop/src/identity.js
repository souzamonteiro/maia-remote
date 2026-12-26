const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const crypto = require('node:crypto');

function loadFullIdentity(userDataDir) {
  const filePath = path.join(userDataDir, 'identity.json');
  try {
    if (fs.existsSync(filePath)) {
      const saved = JSON.parse(fs.readFileSync(filePath, 'utf8'));
      if (saved && saved.publicKey && saved.privateKey) {
        return {
          displayName: saved.displayName || os.hostname(),
          platform: process.platform,
          publicKey: saved.publicKey,
          privateKey: saved.privateKey,
        };
      }
    }
  } catch {
    // Regenerate if corrupted
  }

  const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519', {
    publicKeyEncoding: { type: 'spki', format: 'pem' },
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
  });

  const identity = {
    displayName: os.hostname(),
    publicKey,
    privateKey,
    createdAt: new Date().toISOString(),
  };

  fs.mkdirSync(userDataDir, { recursive: true });
  fs.writeFileSync(filePath, JSON.stringify(identity, null, 2), { mode: 0o600 });

  return {
    displayName: identity.displayName,
    platform: process.platform,
    publicKey: identity.publicKey,
    privateKey: identity.privateKey,
  };
}

function loadOrCreateIdentity(userDataDir) {
  const { displayName, platform, publicKey } = loadFullIdentity(userDataDir);
  return { displayName, platform, publicKey };
}

function signChallenge(userDataDir, nonce) {
  const { privateKey } = loadFullIdentity(userDataDir);
  const keyObj = crypto.createPrivateKey(privateKey);
  return crypto.sign(null, Buffer.from(String(nonce), 'utf8'), keyObj).toString('base64');
}

module.exports = { loadOrCreateIdentity, signChallenge };
