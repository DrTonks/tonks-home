import fs from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import { checkRoot } from './deploy-plan.mjs';

const lock = '.tonks-deploy.lock';
const code = fs.readFileSync(new URL('./deploy-hashes.py', import.meta.url)).toString('base64');
const command = 'python3 -I -B -c "import base64;exec(base64.b64decode(\'' + code + '\'))"';

export function checkNames(names) {
  const seen = new Set();
  for (const name of names) {
    if (typeof name !== 'string' || /[\\:\x00-\x1f\x7f]/.test(name) ||
        name.split('/').some(part => !part || part === '.' || part === '..' || part === lock || /^private-audio$/i.test(part) || /\.local-only\./i.test(part)) ||
        seen.has(name)) {
      throw new Error('Invalid or duplicate deployment path');
    }
    seen.add(name);
  }
}

// Use the raw subsystem here. The convenience wrappers consider duplicate
// mkdir a success and map generic failure as well as ENOENT to "not found".
async function stat(sftp, file) {
  try {
    return await promisify(sftp.sftp.lstat).call(sftp.sftp, file);
  } catch (err) {
    if (err.code === 2) return null;
    throw err;
  }
}

async function checkDirectory(sftp, dir) {
  const info = await stat(sftp, dir);
  if (info && !info.isDirectory()) throw new Error('Unsafe remote directory: ' + dir);
  return !!info;
}

export async function withReleaseLock(sftp, root, preview, action) {
  checkRoot(root);
  let dir = '';
  for (const part of root.slice(1).split('/')) {
    dir += '/' + part;
    if (!await checkDirectory(sftp, dir)) {
      if (preview) return action(false);
      await sftp.mkdir(dir);
    }
  }
  const marker = root + '/' + lock;
  if (await stat(sftp, marker)) throw new Error('Release locked, check for an active or interrupted publish');
  if (preview) return action(true);
  await promisify(sftp.sftp.mkdir).call(sftp.sftp, marker);
  let result, failure;
  try {
    result = await action(true);
  } catch (error) {
    failure = error instanceof Error ? error : new Error(String(error));
  }
  // Empty marker only. A disconnect can remove the raw SFTP channel.
  // Keep the original error (including any recovery instructions) visible.
  try {
    const channel = sftp.sftp;
    if (!channel) throw new Error('SFTP disconnected');
    await promisify(channel.rmdir).call(channel, marker);
  } catch (unlock) {
    const reason = failure?.message ?? 'Release action completed';
    throw new Error(reason + '. Could not release lock: ' + unlock.message +
      '. Check for an active publish before removing the empty .tonks-deploy.lock directory.', { cause: failure ?? unlock });
  }
  if (failure) throw failure;
  return result;
}

// A denied exec request, a forced SFTP account or a missing Python can
// still publish via SFTP. Auth, path, read and protocol failures are fatal.
function hashes(client, request) {
  if (!client?.exec) return null;
  const body = JSON.stringify(request);
  return new Promise((resolve, reject) => {
    client.exec(command, (err, stream) => {
      if (err) return resolve(null);
      let text = '';
      let stderr = '';
      const timer = setTimeout(() => {
        reject(new Error('Timed out verifying the remote files'));
        stream.close();
      }, 60000);
      stream.setEncoding('utf8');
      stream.on('data', data => {
        text += data;
        if (text.length > body.length * 8 + request.names.length * 100 + 4096) {
          reject(new Error('Unexpected deployment verifier output'));
          stream.close();
        }
      });
      stream.stderr.on('data', data => { if (stderr.length < 256) stderr += data; });
      stream.once('error', err => { clearTimeout(timer); reject(err); });
      stream.once('close', status => {
        clearTimeout(timer);
        if (status === 42) return reject(new Error('Unsafe or unreadable remote target'));
        if (status === 126 || status === 127 || /sftp connections only/i.test(text + stderr)) return resolve(null);
        if (status !== 0) return reject(new Error('Remote verification process failed'));
        try {
          const rows = JSON.parse(text);
          if (!Array.isArray(rows) || rows.length !== request.names.length ||
              rows.some((row, i) => !Array.isArray(row) || row.length !== 2 || row[0] !== request.names[i] ||
                (row[1] !== null && (typeof row[1] !== 'string' || !/^[a-f0-9]{64}$/.test(row[1]))))) {
            throw new Error('Invalid remote checksum response');
          }
          resolve(new Map(rows));
        } catch (cause) { reject(cause); }
      });
      stream.end(body);
    });
  });
}

export async function inspect(sftp, root, names, { dryRun, full, exists = true }) {
  checkRoot(root);
  checkNames(names);
  if (!exists) return { files: new Map(names.map(name => [name, null])), mode: 'new' };
  if (!full) {
    const files = await hashes(sftp.client, { root, names, locked: !dryRun });
    if (files) return { files, mode: 'incremental' };
  }
  // On restricted servers still reject symlinks, special files and read errors.
  // The caller will upload every resource. "unknown" never counts as a match.
  const files = new Map();
  const dirs = new Set([root]);
  async function verify(dir) {
    if (dirs.has(dir)) return;
    await verify(path.posix.dirname(dir));
    await checkDirectory(sftp, dir);
    dirs.add(dir);
  }
  for (const name of names) {
    const file = root + '/' + name;
    await verify(path.posix.dirname(file));
    const info = await stat(sftp, file);
    if (info && !info.isFile()) throw new Error('Unsafe remote file: ' + file);
    files.set(name, info ? 'unknown' : null);
  }
  return { files, mode: full ? 'full' : 'full (SFTP only)' };
}
