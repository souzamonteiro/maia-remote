const fs = require('node:fs');
const fsp = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');

const MAX_REMOTE_FILE_SIZE = 256 * 1024 * 1024;
const DEFAULT_MAX_LIST_BYTES = 48000;

async function listWindowsRoots() {
  const roots = [];
  for (let code = 65; code <= 90; code += 1) {
    const drive = `${String.fromCharCode(code)}:\\`;
    try {
      await fsp.access(drive, fs.constants.R_OK);
      roots.push({ name: drive, path: drive, isDirectory: true, size: 0 });
    } catch {
      // Drive letter not mounted
    }
  }
  return roots;
}

async function listDirectory(rawPath, { maxBytes = DEFAULT_MAX_LIST_BYTES, homeDir = os.homedir(), platform = process.platform } = {}) {
  if (platform === 'win32' && rawPath === '__ROOTS__') {
    const entries = await listWindowsRoots();
    return {
      currentPath: '__ROOTS__',
      parentPath: null,
      homePath: homeDir,
      entries,
      truncated: false,
    };
  }

  const target = typeof rawPath === 'string' && rawPath.trim() ? path.resolve(rawPath.trim()) : homeDir;
  const stat = await fsp.stat(target);
  if (!stat.isDirectory()) {
    throw new Error('Path is not a directory');
  }

  const dirents = await fsp.readdir(target, { withFileTypes: true });
  const rawEntries = [];
  for (const dirent of dirents) {
    const fullPath = path.join(target, dirent.name);
    let isDirectory = dirent.isDirectory();
    let size = 0;
    try {
      const st = await fsp.stat(fullPath);
      isDirectory = st.isDirectory();
      size = isDirectory ? 0 : st.size;
    } catch {
      continue;
    }
    rawEntries.push({ name: dirent.name, path: fullPath, isDirectory, size });
  }

  rawEntries.sort((a, b) => {
    if (a.isDirectory !== b.isDirectory) return a.isDirectory ? -1 : 1;
    return a.name.localeCompare(b.name, undefined, { sensitivity: 'base' });
  });

  const parentCandidate = path.dirname(target);
  let parentPath = parentCandidate !== target ? parentCandidate : null;
  if (platform === 'win32' && parentPath === null) {
    parentPath = '__ROOTS__';
  }

  const entries = [];
  let estimatedBytes = Buffer.byteLength(JSON.stringify({
    currentPath: target,
    parentPath,
    homePath: homeDir,
    truncated: false,
    entries: [],
  }));
  let truncated = false;

  for (const entry of rawEntries) {
    const entrySize = Buffer.byteLength(JSON.stringify(entry)) + 1;
    if (estimatedBytes + entrySize > maxBytes) {
      truncated = true;
      break;
    }
    entries.push(entry);
    estimatedBytes += entrySize;
  }

  return {
    currentPath: target,
    parentPath,
    homePath: homeDir,
    entries,
    truncated,
  };
}

async function statReadableFile(rawPath, maxSize = MAX_REMOTE_FILE_SIZE) {
  if (typeof rawPath !== 'string' || !rawPath.trim()) {
    throw new Error('Invalid file path');
  }
  const filePath = path.resolve(rawPath.trim());
  const st = await fsp.stat(filePath);
  if (!st.isFile()) {
    throw new Error('Selected item is not a file');
  }
  if (st.size > maxSize) {
    throw new Error('File exceeds 256 MiB');
  }
  await fsp.access(filePath, fs.constants.R_OK);
  return {
    path: filePath,
    name: path.basename(filePath),
    size: st.size,
  };
}

async function readFileSlice(rawPath, offset, length) {
  if (!Number.isSafeInteger(offset) || offset < 0 || !Number.isSafeInteger(length) || length < 0 || length > 65536) {
    throw new Error('Invalid file read range');
  }
  const filePath = path.resolve(String(rawPath || ''));
  const fh = await fsp.open(filePath, 'r');
  try {
    const buf = Buffer.alloc(length);
    const { bytesRead } = await fh.read(buf, 0, length, offset);
    return buf.subarray(0, bytesRead);
  } finally {
    await fh.close();
  }
}

module.exports = {
  MAX_REMOTE_FILE_SIZE,
  listDirectory,
  statReadableFile,
  readFileSlice,
};
