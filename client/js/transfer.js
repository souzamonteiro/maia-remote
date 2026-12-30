// Keep JSON frames below the negotiated SCTP message limit and avoid filling
// the shared WebRTC send queue while mouse and keyboard events are in flight.
const chunkSize = 12 * 1024;
const maxFileSize = 256 * 1024 * 1024;

function waitForDrain(channel) {
  return new Promise((resolve, reject) => {
    const finish = error => {
      clearTimeout(timer);
      channel.removeEventListener('bufferedamountlow', drained);
      channel.removeEventListener('close', closed);
      channel.removeEventListener('error', closed);
      if (error) reject(error);
      else resolve();
    };
    const drained = () => finish();
    const closed = () => finish(new Error('Transfer interrupted'));
    const timer = setTimeout(closed, 30000);
    channel.bufferedAmountLowThreshold = 128 * 1024;
    channel.addEventListener('bufferedamountlow', drained);
    channel.addEventListener('close', closed);
    channel.addEventListener('error', closed);
  });
}

export async function sendMessage(channel, message) {
  if (channel?.readyState !== 'open') throw new Error('Transfer channel unavailable');
  const frame = JSON.stringify(message);
  if (new TextEncoder().encode(frame).length > 64000) throw new Error('Clipboard text too large');
  if (channel.bufferedAmount > 512 * 1024) await waitForDrain(channel);
  if (channel.readyState !== 'open') throw new Error('Transfer interrupted');
  channel.send(frame);
}

export const transferChunkSize = chunkSize;

function bytesToBase64(bytes) {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

export async function sendFileFromChunks(channel, { name, size, readChunk }, progress = () => {}) {
  if (!Number.isSafeInteger(size) || size < 0 || size > maxFileSize) {
    throw new Error('File exceeds 256 MiB');
  }
  const id = crypto.randomUUID();
  await sendMessage(channel, { kind: 'fileStart', id, name, total: size });
  for (let offset = 0; offset < size; offset += chunkSize) {
    const length = Math.min(chunkSize, size - offset);
    const bytes = new Uint8Array(await readChunk(offset, length));
    if (!bytes.length) throw new Error('Unexpected end of file');
    const data = bytesToBase64(bytes);
    await sendMessage(channel, { kind: 'fileChunk', id, data });
    if (offset % (chunkSize * 32) === 0) progress(Math.floor(100 * offset / size));
  }
  await sendMessage(channel, { kind: 'fileEnd', id });
}

export async function sendFile(channel, file, progress) {
  return sendFileFromChunks(
    channel,
    {
      name: file.name,
      size: file.size,
      readChunk: (offset, length) => file.slice(offset, offset + length).arrayBuffer(),
    },
    progress
  );
}

// One incoming file per direction and per authorized session.
export function fileReceiver() {
  let file;
  return msg => {
    if (msg.kind === 'fileStart') {
      file = null;
      if (!Number.isSafeInteger(msg.total) || msg.total < 0 || msg.total > maxFileSize ||
          typeof msg.id !== 'string' || typeof msg.name !== 'string') {
        throw new Error('Invalid file or size exceeds 256 MiB');
      }
      file = { id: msg.id, name: msg.name, total: msg.total, size: 0, parts: [] };
    } else if (file && msg.id === file.id) {
      if (msg.kind === 'fileChunk') {
        const chunk = atob(msg.data);
        if (!chunk.length || chunk.length > 16384 || file.size + chunk.length > file.total) {
          file = null;
          throw new Error('Invalid file chunk');
        }
        const bytes = new Uint8Array(chunk.length);
        for (let i = 0; i < chunk.length; i++) bytes[i] = chunk.charCodeAt(i);
        file.parts.push(bytes);
        file.size += bytes.length;
      } else if (msg.kind === 'fileEnd') {
        const received = file;
        file = null;
        if (received.size !== received.total) throw new Error('Incomplete file');
        return new File(received.parts, received.name || 'download.bin');
      }
    }
  };
}
