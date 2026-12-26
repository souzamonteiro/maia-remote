const format = (level, message, ...args) => {
  const ts = new Date().toISOString();
  console[level === 'error' ? 'error' : 'log'](`[${ts}] [${level.toUpperCase()}] ${message}`, ...args);
};

export default {
  info: (msg, ...args) => format('info', msg, ...args),
  warn: (msg, ...args) => format('warn', msg, ...args),
  error: (msg, ...args) => format('error', msg, ...args),
};
