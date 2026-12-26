const fs = require('node:fs');
const path = require('node:path');

class LocalAuditLogger {
  constructor(userDataDir) {
    this.filePath = path.join(userDataDir, 'audit.jsonl');
  }

  record(event, details = {}) {
    try {
      const entry = JSON.stringify({
        ts: new Date().toISOString(),
        event,
        ...details,
      });
      fs.mkdirSync(path.dirname(this.filePath), { recursive: true });
      fs.appendFileSync(this.filePath, `${entry}\n`, 'utf8');
    } catch {
      // Best-effort local audit logging
    }
  }
}

module.exports = { LocalAuditLogger };
