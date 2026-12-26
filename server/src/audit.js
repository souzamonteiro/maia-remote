import { appendFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { mkdirSync } from 'node:fs';
import logger from './logger.js';

export class AuditLogger {
  constructor(filePath) {
    this.filePath = filePath || null;
    if (this.filePath) {
      try {
        mkdirSync(dirname(this.filePath), { recursive: true });
      } catch (err) {
        logger.error('Failed to create audit log directory:', err.message);
        this.filePath = null;
      }
    }
  }

  record(event, details = {}) {
    if (!this.filePath) return;
    const entry = JSON.stringify({
      ts: new Date().toISOString(),
      event,
      ...details,
    });
    appendFile(this.filePath, `${entry}\n`, 'utf8').catch(err => {
      logger.error('Failed to write audit log:', err.message);
    });
  }
}
