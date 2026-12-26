const fs = require('node:fs');
const path = require('node:path');

class TrustedPeersStore {
  constructor(userDataDir) {
    this.filePath = path.join(userDataDir, 'trusted-peers.json');
  }

  load() {
    try {
      if (fs.existsSync(this.filePath)) {
        const data = JSON.parse(fs.readFileSync(this.filePath, 'utf8'));
        return {
          unattendedEnabled: Boolean(data?.unattendedEnabled),
          peers: Array.isArray(data?.peers) ? data.peers : [],
        };
      }
    } catch {
      // Fallback to safe defaults
    }
    return { unattendedEnabled: false, peers: [] };
  }

  save(state) {
    fs.mkdirSync(path.dirname(this.filePath), { recursive: true });
    fs.writeFileSync(
      this.filePath,
      JSON.stringify(
        {
          unattendedEnabled: Boolean(state.unattendedEnabled),
          peers: Array.isArray(state.peers) ? state.peers : [],
        },
        null,
        2
      ),
      { mode: 0o600 }
    );
  }

  setUnattendedEnabled(enabled) {
    const state = this.load();
    state.unattendedEnabled = Boolean(enabled);
    this.save(state);
    return state;
  }

  trustPeer({ fingerprint, displayName, permissions }) {
    if (!fingerprint) return this.load();
    const state = this.load();
    const filtered = state.peers.filter(p => p.fingerprint !== fingerprint);
    filtered.push({
      fingerprint,
      displayName: displayName || 'Trusted Controller',
      permissions: {
        viewScreen: true,
        controlInput: Boolean(permissions?.controlInput),
        transferFiles: Boolean(permissions?.transferFiles),
      },
      trustedAt: new Date().toISOString(),
    });
    state.peers = filtered;
    this.save(state);
    return state;
  }

  findTrustedPeer(fingerprint) {
    if (!fingerprint) return null;
    const state = this.load();
    if (!state.unattendedEnabled) return null;
    return state.peers.find(p => p.fingerprint === fingerprint) || null;
  }

  clearAll() {
    const state = { unattendedEnabled: false, peers: [] };
    this.save(state);
    return state;
  }
}

module.exports = { TrustedPeersStore };
