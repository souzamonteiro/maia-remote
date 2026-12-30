const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { listDirectory, statReadableFile, readFileSlice } = require('../src/remote-files');

test('listDirectory sorts folders before files, respects byte budget, and reads chunks accurately', async t => {
  const tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'maia-remote-files-'));
  t.after(() => fs.rm(tmp, { recursive: true, force: true }));

  await fs.mkdir(path.join(tmp, 'zeta-dir'));
  await fs.mkdir(path.join(tmp, 'alpha-dir'));
  const payload = Buffer.from('Hello Maia Remote binary payload 0123456789');
  await fs.writeFile(path.join(tmp, 'report.txt'), payload);
  await fs.writeFile(path.join(tmp, 'a-first.bin'), Buffer.alloc(16, 42));

  const listed = await listDirectory(tmp, { homeDir: tmp });
  assert.equal(listed.currentPath, tmp);
  assert.equal(listed.truncated, false);
  assert.deepEqual(
    listed.entries.map(e => `${e.isDirectory ? 'D' : 'F'}:${e.name}`),
    ['D:alpha-dir', 'D:zeta-dir', 'F:a-first.bin', 'F:report.txt']
  );

  // Truncation keeps JSON response strictly below maxBytes
  const tight = await listDirectory(tmp, { homeDir: tmp, maxBytes: 260 });
  assert.equal(tight.truncated, true);
  assert(Buffer.byteLength(JSON.stringify(tight)) <= 260);

  // statReadableFile rejects directories and accepts files
  await assert.rejects(() => statReadableFile(path.join(tmp, 'alpha-dir')), /not a file/i);
  const info = await statReadableFile(path.join(tmp, 'report.txt'));
  assert.equal(info.name, 'report.txt');
  assert.equal(info.size, payload.length);

  // readFileSlice streams exact slices
  const s1 = await readFileSlice(info.path, 0, 10);
  const s2 = await readFileSlice(info.path, 10, 100);
  assert.deepEqual(Buffer.concat([s1, s2]), payload);
});
