// Chromium 134: jitterBufferTarget alone sets a minimum. Ask the receiver
// scheduler to decode complete frames immediately, even after sparse updates.
module.exports = function configurePlayout(app) {
  if (process.platform === 'darwin' && !app.commandLine.hasSwitch('force-fieldtrials')) {
    app.commandLine.appendSwitch('force-fieldtrials', 'WebRTC-ForcePlayoutDelay/min_ms:0,max_ms:0/');
  }
};
