const test = require('node:test');
const assert = require('node:assert/strict');
const api = import('../../client/js/transfer.js');

test('chunked transfers preserve binary data and names including empty files', async () => {
  const { fileReceiver, sendFile } = await api;
  const receive = fileReceiver();
  for (const size of [0, 1, 12288, 1200000]) {
    let output;
    const channel = { readyState: 'open', send(frame) { output = receive(JSON.parse(frame)); } };
    const bytes = Uint8Array.from({ length: size }, (_, i) => i % 256);
    await sendFile(channel, new File([bytes], 'ação.bin'), () => {});
    assert.equal(output.name, 'ação.bin');
    assert.deepEqual(new Uint8Array(await output.arrayBuffer()), bytes);
  }
});

test('a full channel waits, resumes on drain, and rejects a disconnected send', async () => {
  const { sendMessage } = await api;
  const channel = new EventTarget();
  const sent = [];
  Object.assign(channel, { readyState: 'open', bufferedAmount: 900000, send: frame => sent.push(frame) });
  const pending = sendMessage(channel, { kind: 'clipboard', text: 'Olá' });
  assert.equal(sent.length, 0);
  channel.dispatchEvent(new Event('bufferedamountlow'));
  await pending;
  assert.equal(JSON.parse(sent[0]).text, 'Olá');
  const interrupted = sendMessage(channel, {});
  channel.dispatchEvent(new Event('close'));
  await assert.rejects(interrupted, /interrupted/);
  assert.equal(sent.length, 1);
});

test('incomplete files and events outside the original session are discarded', async () => {
  const { fileReceiver } = await api;
  const receive = fileReceiver();
  receive({ kind: 'fileStart', name: 'part', total: 32, id: 'one' });
  const end = { kind: 'fileEnd', id: 'one' };
  assert.equal(fileReceiver()(end), undefined);
  assert.throws(() => receive(end), /Incomplete/);
  assert.equal(receive(end), undefined);
});

test('sendFileFromChunks streams remote files via chunk reader callback', async () => {
  const { fileReceiver, sendFileFromChunks } = await api;
  const receive = fileReceiver();
  const payload = Uint8Array.from({ length: 30000 }, (_, i) => (i * 7) % 256);
  let output;
  const channel = { readyState: 'open', send(frame) { output = receive(JSON.parse(frame)); } };
  await sendFileFromChunks(channel, {
    name: 'remoto.dat',
    size: payload.length,
    readChunk: async (offset, length) => payload.subarray(offset, offset + length),
  });
  assert.equal(output.name, 'remoto.dat');
  assert.deepEqual(new Uint8Array(await output.arrayBuffer()), payload);
});
