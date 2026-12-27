import { createHash, randomInt, randomUUID } from 'node:crypto';

export function normalizeAddress(raw) {
  if (typeof raw !== 'string') return null;
  const digits = raw.replace(/[\s-]+/g, '');
  return /^\d{9}$/.test(digits) ? digits : null;
}

export function formatAddress(digits) {
  if (!/^\d{9}$/.test(digits)) return digits;
  return `${digits.slice(0, 3)} ${digits.slice(3, 6)} ${digits.slice(6, 9)}`;
}

export function deriveAddress(seed) {
  const hash = createHash('sha256').update(seed).digest();
  const num = hash.readUInt32BE(0) % 900_000_000 + 100_000_000;
  return String(num);
}

export class DeviceRegistry {
  constructor() {
    this.byAddress = new Map();
    this.bySocket = new Map();
    this.sessions = new Map();
  }

  allocateAddress(preferredSeed) {
    if (preferredSeed) {
      let candidate = deriveAddress(preferredSeed);
      for (let i = 0; i < 10; i++) {
        if (!this.byAddress.has(candidate)) return candidate;
        candidate = deriveAddress(`${preferredSeed}:${i}`);
      }
    }
    for (let i = 0; i < 50; i++) {
      const candidate = String(randomInt(100_000_000, 1_000_000_000));
      if (!this.byAddress.has(candidate)) return candidate;
    }
    throw new Error('Unable to allocate unique Maia address');
  }

  register({ ws, displayName, platform, mode, publicKey }) {
    const existing = this.bySocket.get(ws);
    if (existing) {
      this.unregister(ws);
    }

    const address = this.allocateAddress(publicKey || null);
    const device = {
      id: randomUUID(),
      address,
      formattedAddress: formatAddress(address),
      displayName: displayName.trim().slice(0, 50),
      platform: typeof platform === 'string' ? platform.slice(0, 24) : 'unknown',
      mode: mode === 'host' ? 'host' : 'controller',
      publicKey: typeof publicKey === 'string' ? publicKey : null,
      ws,
      connectedAt: Date.now(),
    };

    this.byAddress.set(address, device);
    this.bySocket.set(ws, device);
    return device;
  }

  getBySocket(ws) {
    return this.bySocket.get(ws) || null;
  }

  getByAddress(rawAddress) {
    const normalized = normalizeAddress(rawAddress);
    if (!normalized) return null;
    return this.byAddress.get(normalized) || null;
  }

  isBusy(deviceId) {
    for (const session of this.sessions.values()) {
      if (session.hostId === deviceId || session.controllerId === deviceId) return true;
    }
    return false;
  }

  createSession({ controller, host, permissions }) {
    const sessionId = randomUUID();
    const session = {
      id: sessionId,
      controllerId: controller.id,
      controllerAddress: controller.address,
      hostId: host.id,
      hostAddress: host.address,
      requestedPermissions: {
        viewScreen: Boolean(permissions?.viewScreen ?? true),
        controlInput: Boolean(permissions?.controlInput ?? true),
        transferFiles: Boolean(permissions?.transferFiles ?? false),
      },
      grantedPermissions: null,
      state: 'pending',
      createdAt: Date.now(),
    };
    this.sessions.set(sessionId, session);
    return session;
  }

  getSession(sessionId) {
    return this.sessions.get(sessionId) || null;
  }

  closeSession(sessionId) {
    const session = this.sessions.get(sessionId);
    if (!session) return null;
    session.state = 'closed';
    this.sessions.delete(sessionId);
    return session;
  }

  unregister(ws) {
    const device = this.bySocket.get(ws);
    if (!device) return { device: null, closedSessions: [] };

    this.bySocket.delete(ws);
    this.byAddress.delete(device.address);

    const closedSessions = [];
    for (const [sessionId, session] of this.sessions.entries()) {
      if (session.controllerId === device.id || session.hostId === device.id) {
        this.sessions.delete(sessionId);
        session.state = 'closed';
        closedSessions.push(session);
      }
    }
    return { device, closedSessions };
  }
}
