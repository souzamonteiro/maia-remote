export class SignalingClient {
  constructor(url) {
    this.url = url;
    this.ws = null;
    this.listeners = new Map();
    this.pending = new Map();
    this.seq = 0;
    this.manualClose = false;
    this.reconnectDelayMs = 1000;
    this.reconnectTimer = null;
  }

  on(type, handler) {
    if (!this.listeners.has(type)) this.listeners.set(type, new Set());
    this.listeners.get(type).add(handler);
  }

  off(type, handler) {
    this.listeners.get(type)?.delete(handler);
  }

  emit(type, payload) {
    for (const handler of this.listeners.get(type) || []) {
      handler(payload);
    }
  }

  connect() {
    this.manualClose = false;
    clearTimeout(this.reconnectTimer);
    return new Promise((resolve, reject) => {
      const ws = new WebSocket(this.url);
      this.ws = ws;
      let settled = false;

      ws.addEventListener('open', () => {
        this.reconnectDelayMs = 1000;
        settled = true;
        this.emit('open', {});
        resolve();
      });

      ws.addEventListener('close', () => {
        for (const { reject: rej } of this.pending.values()) {
          rej(new Error('Signaling connection closed'));
        }
        this.pending.clear();
        this.emit('close', {});
        if (!this.manualClose) {
          this.scheduleReconnect();
        }
      });

      ws.addEventListener('error', err => {
        this.emit('error', err);
        if (!settled) {
          settled = true;
          reject(new Error(`Failed to connect to signaling server (${this.url})`));
        }
      });

      ws.addEventListener('message', event => {
        try {
          const msg = JSON.parse(event.data);
          if (msg.requestId && this.pending.has(msg.requestId)) {
            const { resolve: res, reject: rej } = this.pending.get(msg.requestId);
            this.pending.delete(msg.requestId);
            if (msg.type === 'error') {
              rej(new Error(msg.payload?.message || 'Signaling error'));
            } else {
              res(msg);
            }
            return;
          }
          this.emit(msg.type, msg.payload);
        } catch {
          // Ignore malformed JSON frames
        }
      });
    });
  }

  scheduleReconnect() {
    clearTimeout(this.reconnectTimer);
    const delay = this.reconnectDelayMs;
    this.reconnectDelayMs = Math.min(this.reconnectDelayMs * 2, 15000);
    this.emit('reconnecting', { delayMs: delay });
    this.reconnectTimer = setTimeout(() => {
      this.connect().catch(() => {
        // Next close event will schedule another attempt
      });
    }, delay);
  }

  send(type, payload = {}, requestId) {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) {
      throw new Error('Not connected to signaling server');
    }
    this.ws.send(JSON.stringify({ version: 1, type, payload, requestId }));
  }

  request(type, payload = {}) {
    const requestId = `req-${++this.seq}`;
    return new Promise((resolve, reject) => {
      this.pending.set(requestId, { resolve, reject });
      try {
        this.send(type, payload, requestId);
      } catch (err) {
        this.pending.delete(requestId);
        reject(err);
      }
    });
  }

  close() {
    this.manualClose = true;
    clearTimeout(this.reconnectTimer);
    this.ws?.close();
  }
}
