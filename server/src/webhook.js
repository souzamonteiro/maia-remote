import logger from './logger.js';

export class WebhookNotifier {
  constructor(url, secret = '') {
    this.url = url || '';
    this.secret = secret || '';
  }

  emit(event, payload = {}) {
    if (!this.url) return;
    const body = JSON.stringify({
      version: 1,
      service: 'maia-remote',
      ts: new Date().toISOString(),
      event,
      payload,
    });
    const headers = { 'Content-Type': 'application/json' };
    if (this.secret) {
      headers['X-Maia-Webhook-Secret'] = this.secret;
    }

    fetch(this.url, {
      method: 'POST',
      headers,
      body,
      signal: AbortSignal.timeout(4000),
    }).catch(err => {
      logger.warn('Webhook delivery failed:', err.message);
    });
  }
}
