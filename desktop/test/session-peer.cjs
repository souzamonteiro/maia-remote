// Use session-e2e.sh to isolate the desktop, profiles, clipboard and downloads.
const { app, BrowserWindow, session, clipboard } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');

const { MAIA_TMP: base, ROLE: role } = process.env;
assert(base && ['A', 'B'].includes(role));
const other = role === 'A' ? 'B' : 'A';
const dir = path.join(base, 'profile-' + role);
fs.mkdirSync(dir);
app.setPath('userData', dir);
app.disableHardwareAcceleration();
const mark = (name, text = 'ok') => fs.writeFileSync(path.join(base, name), text);
const read = name => fs.existsSync(path.join(base, name)) && fs.readFileSync(path.join(base, name), 'utf8');
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));

async function wait(label, check) {
  for (let i = 0; i < 160; i++) {
    const result = await check();
    if (result) return result;
    await delay(100);
  }
  throw new Error(`${role} timed out waiting for ${label}`);
}

require('../src/main.js');

app.whenReady().then(async () => {
  const win = BrowserWindow.getAllWindows()[0];
  const run = code => win.webContents.executeJavaScript(code, true);
  session.defaultSession.on('will-download', (_, item) => {
    const name = item.getFilename();
    assert.match(name, /^[AB][012]\.bin$/);
    const dest = path.join(dir, name);
    item.setSavePath(dest);
    item.once('done', (_, state) => {
      assert.equal(state, 'completed');
      const bytes = fs.readFileSync(dest);
      assert.equal(bytes.length, 1200000);
      assert(bytes.every(byte => byte === 77));
      mark('download-' + name);
    });
  });
  await wait('registration', () => run('document.getElementById("serverStatus")?.textContent === "Connected"'));
  mark(role, await run('myAddress.textContent'));
  await run(`
    navigator.mediaDevices.getUserMedia = async ({video}) => {
      const { maxWidth, maxHeight, maxFrameRate } = video.mandatory;
      if (maxWidth !== 1280 || maxHeight !== 720 || maxFrameRate !== 60) {
        throw new Error('Unexpected Linux capture constraints');
      }
      const canvas = document.createElement('canvas');
      canvas.width = 480;
      canvas.height = 240;
      const ctx = canvas.getContext('2d');
      const timer = setInterval(() => {
        ctx.fillRect(0, 0, 480, 240);
        ctx.clearRect(Date.now() % 450, 0, 20, 220);
      }, 80);
      const stream = canvas.captureStream(12);
      const track = stream.getVideoTracks()[0];
      const stop = track.stop.bind(track);
      track.stop = () => { clearInterval(timer); stop(); };
      return stream;
    };
    true
  `);
  const target = await wait('other peer', () => read(other));
  for (let round = 0; round < 4; round++) {
    const host = role === (round % 2 ? 'B' : 'A');
    const transfer = round !== 3;
    if (!host) {
      await run(`
        liveDisplay.checked = ${round >= 2};
        reqTransferFiles.checked = ${transfer};
        reqControlInput.checked = false;
        remoteAddressInput.value = ${JSON.stringify(target)};
        connectBtn.click()
      `);
    } else if (round < 2) {
      await wait('authorization prompt', () => run('!authModal.hidden'));
      assert.equal(await run('trustDeviceWrap.hidden'), false);
      await run('trustDeviceCheckbox.checked = true; acceptBtn.click()');
    }
    // Rounds 2 and 3 must be authorized without a second click.
    await wait('session ' + round, () => run('!sessionView.hidden'));
    if (!host) {
      await wait('video', () => run(round >= 2
        ? '!liveCanvas.hidden && liveCanvas.width === 480 && liveCanvas.height === 240'
        : 'remoteVideo.videoWidth === 480'));
    }
    if (host && round < 2) {
      await wait('saved trust', () => run('trustedNames.textContent.length > 0'));
      await run('unattendedToggle.click()');
      await wait('opt in', () => run('maiaDesktop.getTrustedState().then(s => s.unattendedEnabled)'));
    }
    if (transfer) {
      await wait('transfer channel', () => run('!sendFileBtn.hidden && !sendFileBtn.disabled'));
      assert(await run('!autoClipboard.checked'));
      if (round === 2) {
        clipboard.writeText('private-' + role);
        await run('autoClipboard.click()');
        mark('enabled-' + role);
        await wait('both enabled', () => read('enabled-' + other));
        await delay(650);
        assert.equal(clipboard.readText(), 'private-' + role);
        win.hide();
        mark('hidden-' + role);
        await wait('both hidden', () => read('hidden-' + other));
      }
      for (const sender of ['A', 'B']) {
        const token = sender + round;
        if (role === sender) {
          if (round !== 2) win.focus();
          await delay(180);
          clipboard.writeText(token);
          if (round !== 2) await run('syncClipboardBtn.click()');
          await wait('clipboard receipt', () => read('clip-' + token));
          await wait('remote acknowledgment', () => run('sessionStatus.classList.contains("ok") && /copied|copiado/i.test(sessionStatus.textContent)'));
          await run(`{
            const data = new DataTransfer();
            data.items.add(new File([new Uint8Array(1200000).fill(77)], "${token}.bin"));
            fileInput.files = data.files;
            fileInput.dispatchEvent(new Event('change'));
          }`);
        } else {
          await wait('received clipboard', async () => clipboard.readText() === token &&
            await run('sessionStatus.classList.contains("ok") && !sessionStatus.textContent.includes(".bin")'));
          mark('clip-' + token);
        }
        await wait('download', () => read('download-' + token + '.bin'));
      }
    } else {
      assert(await run('autoClipboardWrap.hidden && !autoClipboard.checked && sendFileBtn.hidden && syncClipboardBtn.hidden'));
    }
    if (round === 2) win.show();
    console.log(role, host ? 'host' : 'controller', 'round', round, 'OK');
    mark('ready-' + round + role);
    await wait('other peer to finish', () => read('ready-' + round + other));
    if (host) await run('hostDisconnectBtn.click()');
    await wait('disconnect', () => run('sessionView.hidden'));
    await delay(250);
  }
  await run('clearTrustedBtn.click()');
  await wait('clear trust', () => run('trustedNames.textContent.length === 0 && !unattendedToggle.checked'));
  mark('done-' + role);
  await wait('completion', () => read('done-' + other));
  app.exit(0);
}).catch(err => {
  console.error(role, err);
  app.exit(1);
});
