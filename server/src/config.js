const DEFAULT_ICE_SERVERS = [{ urls: 'stun:stun.l.google.com:19302' }];

function parseIceServers(raw) {
  if (!raw) return DEFAULT_ICE_SERVERS;
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : DEFAULT_ICE_SERVERS;
  } catch {
    return DEFAULT_ICE_SERVERS;
  }
}

function normalizeBasePath(raw) {
  if (!raw || raw === '/') return '/';
  const withLeading = raw.startsWith('/') ? raw : `/${raw}`;
  return withLeading.endsWith('/') ? withLeading : `${withLeading}/`;
}

export function loadConfig(env = process.env) {
  const port = Number.parseInt(env.PORT || '3091', 10);
  const maxMessageBytes = Number.parseInt(env.MAX_MESSAGE_BYTES || '65536', 10);
  const rateLimitTokens = Number.parseInt(env.RATE_LIMIT_MESSAGES || '180', 10);

  return {
    host: env.HOST || '127.0.0.1',
    port: Number.isFinite(port) && port > 0 ? port : 3091,
    basePath: normalizeBasePath(env.BASE_PATH),
    maxMessageBytes: Number.parseInt(env.MAX_MESSAGE_BYTES || '65536', 10) || 65536,
    rateLimitTokens: Number.parseInt(env.RATE_LIMIT_MESSAGES || '180', 10) || 180,
    rateLimitInterval: 10000,
    sessionRequestLimit: Number.parseInt(env.SESSION_REQUEST_LIMIT || '10', 10) || 10,
    sessionRequestWindowMs: 60000,
    auditLogPath: env.AUDIT_LOG_PATH || '',
    adminToken: env.ADMIN_TOKEN || '',
    webhookUrl: env.WEBHOOK_URL || '',
    webhookSecret: env.WEBHOOK_SECRET || '',
    allowedOrigins: (env.ALLOWED_ORIGINS || '')
      .split(',')
      .map(s => s.trim())
      .filter(Boolean),
    rtcConfig: {
      iceServers: parseIceServers(env.ICE_SERVERS),
      iceTransportPolicy: env.ICE_TRANSPORT_POLICY === 'relay' ? 'relay' : 'all',
    },
  };
}

export default loadConfig();
