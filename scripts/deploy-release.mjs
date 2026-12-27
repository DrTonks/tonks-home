import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { digest, publishPlan, validateArtifacts } from './deploy-plan.mjs';
import { checkNames, inspect, withReleaseLock } from './deploy-inspect.mjs';

export function options(args) {
  const flags = new Set(args.filter(arg => arg !== '--'));
  const dryRun = flags.delete('--dry-run');
  const full = flags.delete('--full');
  const rollback = flags.delete('--rollback');
  const recover = flags.delete('--recover');
  if (flags.size || (rollback && recover)) throw new Error('Usage: pnpm run deploy [--dry-run] [--full] [--rollback | --recover]');
  return { dryRun, full, rollback, recover };
}

export function snapshotDir(root, { host, port, remoteDir, username }) {
  return path.join(root, '.tmp', 'releases', digest(JSON.stringify([host, port, remoteDir, username])));
}

const flatten = plan => [...plan.assets, ...plan.html];
const records = plan => flatten(plan).map(({ name, hash }) => ({ name, hash }));
const bytes = files => files.reduce((n, file) => n + file.bytes.length, 0);

function compare(plan, files, mode) {
  const assets = plan.assets.filter(f => files.get(f.name) !== f.hash);
  const reuse = plan.assets.filter(f => files.get(f.name) === f.hash);
  const upload = [...assets, ...plan.html];
  const missing = upload.filter(f => files.get(f.name) === null);
  return {
    selected: { assets, html: plan.html },
    report: {
      mode, total: flatten(plan).length, missing: missing.length,
      reused: reuse.length, savedBytes: bytes(reuse),
      uploads: upload.length, uploadBytes: bytes(upload),
      entries: flatten(plan).map(f => ({
        name: f.name, bytes: f.bytes.length,
        status: files.get(f.name) === null ? 'missing'
          : plan.html.includes(f) ? 'entry' : files.get(f.name) === f.hash ? 'reuse' : 'upload',
      })),
    },
  };
}

// Scope the local cache to this destination. It never goes into dist or the
// remote web root. Keep only the two successful manifests and an undo journal.
function snapshots(directory) {
  const index = path.join(directory, 'state.json');
  const state = fs.existsSync(index) ? JSON.parse(fs.readFileSync(index, 'utf8')) : {};
  function save() {
    const temp = index + '.' + randomUUID();
    fs.writeFileSync(temp, JSON.stringify(state), { mode: 0o600, flag: 'wx' });
    fs.renameSync(temp, index);
  }
  function object(hash) {
    if (typeof hash !== 'string' || !/^[a-f0-9]{64}$/.test(hash)) throw new Error('Invalid snapshot hash');
    return path.join(directory, hash);
  }
  function load(hash) {
    const file = object(hash);
    if (!fs.existsSync(file)) return;
    if (!fs.lstatSync(file).isFile()) throw new Error('Invalid snapshot object');
    const content = fs.readFileSync(file);
    if (digest(content) === hash) return content;
  }
  function store(file) {
    if (load(file.hash)) return;
    if (digest(file.bytes) !== file.hash) throw new Error('Invalid local snapshot bytes: ' + file.name);
    const temp = object(file.hash) + '.' + randomUUID();
    fs.writeFileSync(temp, file.bytes, { mode: 0o600, flag: 'wx' });
    fs.renameSync(temp, object(file.hash));
  }
  function read(entries) {
    if (!entries?.length) throw new Error('No matching release snapshot on this machine');
    checkNames(entries.map(f => f.name));
    return entries.map(({ name, hash }) => {
      const content = load(hash);
      if (!content) throw new Error('Missing or corrupt recovery object: ' + name);
      return { name, hash, bytes: content };
    });
  }
  function commit(manifest) {
    if (JSON.stringify(state.current) !== JSON.stringify(manifest)) {
      state.previous = state.current;
      state.current = manifest;
    }
    clear();
  }
  function clear() {
    delete state.pending;
    save();
  }
  function cleanup() {
    // Only unreferenced hash objects in this site's local cache, never remote files.
    const keep = new Set([...(state.previous ?? []), ...state.current].map(f => f.hash));
    for (const file of fs.readdirSync(directory, { withFileTypes: true })) {
      if (file.isFile() && /^[a-f0-9]{64}$/.test(file.name) && !keep.has(file.name)) fs.unlinkSync(object(file.name));
    }
  }
  return { state, save, load, store, read, commit, clear, cleanup };
}

async function backup(sftp, root, selected, files, cache) {
  const pending = [];
  for (const { name, hash: after } of flatten(selected)) {
    const prior = files.get(name);
    // An unchanged entry is still a recovery guard. A subsequent deployment
    // may replace the page while reusing the interrupted release's assets.
    const entry = /\.html$/i.test(name);
    if (prior === null || (prior === after && !entry)) continue;
    const known = prior !== 'unknown';
    if (known && cache.load(prior)) {
      pending.push({ name, hash: prior, after });
      continue;
    }
    const content = await sftp.get(root + '/' + name);
    const hash = digest(content);
    if (known && hash !== prior) throw new Error('Remote target changed during backup: ' + name);
    if (hash === after && !entry) continue;
    cache.store({ name, bytes: content, hash });
    pending.push({ name, hash, after });
  }
  return pending;
}

async function restore(sftp, root, cache, entries, opts, report) {
  if (!entries.length) return;
  const saved = cache.read(entries);
  const { files, mode } = await inspect(sftp, root, entries.map(e => e.name), opts);
  const plan = { assets: [], html: [] };
  for (let i = 0; i < saved.length; i++) {
    const { name, hash, after } = entries[i];
    let current = files.get(name);
    if (current === 'unknown') current = digest(await sftp.get(root + '/' + name));
    if (current === hash) continue;
    if (current !== after) throw new Error('Later change detected, recovery stopped: ' + name);
    const list = /\.html$/i.test(name) ? plan.html : plan.assets;
    list.push(saved[i]);
  }
  report?.(compare(plan, files, 'recovery, ' + mode).report);
  if (!opts.dryRun) await publishPlan(sftp, plan, root);
}

// Lock before comparing remote contents. On a lost connection, the journal
// remains available locally; the next normal release cannot overwrite it.
export async function deploySite(sftp, plan, root, directory, opts = {}, report = () => {}) {
  return withReleaseLock(sftp, root, opts.dryRun, async exists => {
    const cache = snapshots(directory);
    const { state } = cache;
    if (opts.recover) {
      if (!state.pending) throw new Error('No interrupted release journal');
      await restore(sftp, root, cache, state.pending, opts, report);
      if (!opts.dryRun) cache.clear();
      return;
    }
    if (state.pending) throw new Error('Interrupted release: run --recover --dry-run first');
    if (opts.rollback) plan = validateArtifacts(cache.read(state.previous));
    const manifest = records(plan);
    const expected = new Map(manifest.map(f => [f.name, f.hash]));
    // Shared paths must match the active release, not the target of the rollback.
    const active = new Set();
    if (opts.rollback) for (const { name, hash } of state.current) {
      active.add(name);
      expected.set(name, hash);
    }
    const { files, mode } = await inspect(sftp, root, [...expected.keys()], { ...opts, exists });
    let comparison = mode;
    if (opts.rollback) {
      for (const [name, expectedHash] of expected) {
        let hash = files.get(name);
        // Older, unreferenced paths may have been removed or repurposed.
        // Recreate missing paths, but do not overwrite independently edited ones.
        if (hash === null && !active.has(name)) continue;
        if (hash === 'unknown') {
          hash = digest(await sftp.get(root + '/' + name));
          if (!opts.full) {
            files.set(name, hash);
            comparison = 'rollback (SFTP readback)';
          }
        }
        if (hash !== expectedHash) throw new Error('Remote file no longer matches release snapshot: ' + name);
      }
    }
    const { selected, report: summary } = compare(plan, files, comparison);
    report(summary);
    if (opts.dryRun) return;

    fs.mkdirSync(directory, { recursive: true, mode: 0o700 });
    for (const file of flatten(plan)) cache.store(file);
    state.pending = await backup(sftp, root, selected, files, cache);
    cache.save();
    const attempted = new Set();
    try {
      await publishPlan(sftp, selected, root, file => attempted.add(file.name));
    } catch (error) {
      try {
        await restore(sftp, root, cache, state.pending.filter(e => attempted.has(e.name)), opts);
        cache.clear();
      } catch (undo) {
        throw new Error(error.message + '; incomplete rollback: ' + undo.message + '. Run --recover --dry-run');
      }
      throw error;
    }
    try {
      cache.commit(manifest);
    } catch (cause) {
      throw new Error('Remote release activated, but local snapshot commit failed: ' +
        cause.message + '. Keep the local journal and run --recover --dry-run before retrying.', { cause });
    }
    try { cache.cleanup(); }
    catch (err) { console.warn('[deploy] Local snapshot cleanup deferred:', err.message); }
  });
}
