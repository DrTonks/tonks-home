import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { digest, validateArtifacts } from '../scripts/deploy-plan.mjs';
import { deploySite, options, snapshotDir } from '../scripts/deploy-release.mjs';
import { inspect, withReleaseLock } from '../scripts/deploy-inspect.mjs';

const root = '/var/www/html';
const lock = root + '/.tonks-deploy.lock';
const css = root + '/assets/style.css';
const index = root + '/index.html';
const changelog = root + '/help.html';

function build(v = 'old') {
  return validateArtifacts([
    ['assets/style.css', '/* ' + v + ' */'],
    ['assets/app.js', 'console.log(1)'],
    ['assets/留存图.webp', 'unchanged'],
    ['help.html', 'help ' + v],
    ['index.html', '<link rel="stylesheet" href="/assets/style.css"><script src="/assets/app.js"></script>' + v],
  ].map(([name, value]) => ({ name, bytes: Buffer.from(value), hash: digest(value) })));
}

function temporary(t) {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'home-release-'));
  t.after(() => fs.rmSync(temp, { recursive: true, force: true }));
  return temp;
}

function remote() {
  const files = new Map();
  const dirs = new Set(['/var', '/var/www', root]);
  const links = new Set();
  const writes = [];
  return {
    files, dirs, links, writes,
    sftp: {
      lstat(name, cb) {
        if (!files.has(name) && !dirs.has(name) && !links.has(name)) return cb({ code: 2 });
        cb(null, {
          isFile: () => files.has(name) && !links.has(name),
          isDirectory: () => dirs.has(name) && !links.has(name),
        });
      },
      mkdir(name, cb) {
        if (dirs.has(name)) return cb(new Error('Already locked'));
        dirs.add(name);
        writes.push(['lock', name]); cb();
      },
      rmdir(name, cb) {
        assert.equal(name, lock);
        assert.ok(dirs.delete(name));
        writes.push(['unlock', name]); cb();
      },
    },
    client: {
      exec(command, cb) {
        assert.ok(command.startsWith('python3 -I -B -c '));
        assert.ok(!command.includes(root));
        const stream = new EventEmitter();
        stream.stderr = new EventEmitter();
        stream.setEncoding = () => {};
        stream.end = input => {
          const data = JSON.parse(input);
          assert.equal(data.root, root);
          assert.equal(data.locked, dirs.has(lock));
          if (this.failure === 'unsafe') return stream.emit('close', 42);
          if (this.failure === 'missing') return stream.emit('close', 127);
          if (this.failure === 'protocol') {
            stream.emit('data', '[]');
            return stream.emit('close', 0);
          }
          const rows = data.names.map(name => {
            const b = files.get(root + '/' + name);
            return [name, b ? digest(b) : null];
          });
          stream.emit('data', JSON.stringify(rows));
          stream.emit('close', 0);
        };
        cb(null, stream);
      },
    },
    async mkdir(name) { dirs.add(name); writes.push(['mkdir', name]); },
    async put(bytes, name, opts) {
      assert.equal(opts.writeStreamOptions.flags, 'wx');
      assert.ok(!files.has(name));
      writes.push(['put', name]);
      files.set(name, bytes);
    },
    async get(name) { return files.get(name); },
    async posixRename(from, to) {
      writes.push(['rename', to]);
      files.set(to, files.get(from));
      files.delete(from);
    },
  };
}

test('deployment flags reject typos and separate restore modes and destinations', () => {
  assert.equal(options(['--', '--dry-run']).dryRun, true);
  assert.equal(options(['--full']).full, true);
  assert.throws(() => options(['--dryrun']), /Usage/);
  assert.throws(() => options(['--recover', '--rollback']), /Usage/);
  assert.notEqual(snapshotDir('tmp', { host: 'x' }), snapshotDir('tmp', { host: 'y' }));
});

test('preview does no local or remote writes and the second release only stages HTML', async t => {
  const site = remote();
  const cache = path.join(temporary(t), 'snapshots');
  const reports = [];
  const run = opts => deploySite(site, build(), root, cache, opts, v => reports.push(v));
  await run({ dryRun: true });
  assert.equal(reports[0].missing, 5);
  assert.deepEqual(site.writes, []);
  assert.equal(fs.existsSync(cache), false);
  await run();
  site.writes.length = 0;
  await run({ dryRun: true });
  assert.deepEqual(site.writes, []);
  assert.equal(reports[2].uploads, 2);
  assert.equal(reports[2].reused, 3);
  await run();
  assert.deepEqual(site.writes.filter(([op]) => op === 'rename'), [['rename', changelog], ['rename', index]]);
  assert.ok(!site.dirs.has(lock));
  await run({ full: true });
  assert.equal(reports.at(-1).uploads, 5);
  assert.equal(reports.at(-1).mode, 'full');
});

test('equal length change and remote deletion both repaired despite prior manifest', async t => {
  const site = remote();
  const cache = temporary(t);
  await deploySite(site, build(), root, cache);
  const prev = site.files.get(css);
  site.files.set(css, Buffer.alloc(prev.length));
  site.files.delete(root + '/assets/app.js');
  let result;
  await deploySite(site, build(), root, cache, {}, v => { result = v; });
  assert.equal(result.missing, 1);
  assert.equal(result.uploads, 4);
  assert.deepEqual(site.files.get(css), prev);
  assert.ok(site.files.has(root + '/assets/app.js'));
});

test('SFTP-only fallback refuses directory/file symlinks and retains full verification', async t => {
  const site = remote();
  const cache = temporary(t);
  site.client.failure = 'missing';
  await deploySite(site, build(), root, cache);
  for (const target of ['/var/www', root, root + '/assets', css]) {
    site.links.add(target);
    await assert.rejects(deploySite(site, build(), root, cache), /Unsafe/);
    site.links.clear();
  }
  site.client.exec = (_, cb) => cb(new Error('exec denied'));
  await deploySite(site, build(), root, cache, {}, summary => {
    assert.equal(summary.uploads, 5);
    assert.match(summary.mode, /SFTP only/);
  });
});

test('invalid paths, verifier safety errors and incomplete results never trigger a full upload', async t => {
  const site = remote();
  const cache = temporary(t);
  for (const name of ['/absolute', '..', './asset', '../asset', 'a\\b', 'a//b', '.tonks-deploy.lock/file', 'private-audio/file', 'assets/test.local-only.wav']) {
    await assert.rejects(inspect(site, root, [name], { dryRun: true }), /Invalid/);
  }
  for (site.client.failure of ['unsafe', 'protocol']) {
    await assert.rejects(deploySite(site, build(), root, cache), /Unsafe|checksum/);
  }
  assert.ok(!site.writes.some(([op]) => op === 'put'));
  assert.ok(!site.dirs.has(lock));
});

test('lock is exclusive, including the race between lstat and mkdir', async () => {
  const site = remote();
  await withReleaseLock(site, root, false, async () => {
    await assert.rejects(withReleaseLock(site, root, true, () => {}), /locked/);
    await assert.rejects(withReleaseLock(site, root, false, () => {}), /locked/);
    assert.ok(site.dirs.has(lock));
  });
  site.sftp.mkdir = (name, cb) => { site.dirs.add(name); cb(new Error('busy')); };
  await assert.rejects(withReleaseLock(site, root, false, () => {}), /busy/);
  assert.ok(site.dirs.has(lock));
});

test('disconnect and failed unlock preserve the release failure and recovery advice', async () => {
  for (const disconnected of [true, false]) {
    const site = remote();
    await assert.rejects(withReleaseLock(site, root, false, async () => {
      if (disconnected) site.sftp = undefined;
      else site.sftp.rmdir = (_, done) => done(new Error('access denied'));
      throw new Error('incomplete rollback. Run --recover --dry-run');
    }), /incomplete rollback.*--recover --dry-run.*release lock.*(disconnected|denied).*tonks-deploy/);
    assert.ok(site.dirs.has(lock));
  }
  const site = remote();
  await assert.rejects(withReleaseLock(site, root, false, async () => {
    site.sftp = undefined;
  }), /action completed.*release lock/);
});

test('local snapshot failure after activation leaves an actionable recovery journal', async t => {
  const site = remote();
  const cache = temporary(t);
  await deploySite(site, build(), root, cache);
  const rename = fs.renameSync;
  let updates = 0;
  const mocked = t.mock.method(fs, 'renameSync', (from, to) => {
    if (to === path.join(cache, 'state.json') && ++updates === 2) throw new Error('disk full');
    return rename(from, to);
  });
  await assert.rejects(deploySite(site, build('new'), root, cache), /activated.*disk full.*--recover --dry-run/);
  mocked.mock.restore();
  assert.ok(site.files.get(index).toString().endsWith('new'));
  assert.ok(!site.dirs.has(lock));
  await assert.rejects(deploySite(site, build(), root, cache), /Interrupted release/);
  await deploySite(site, null, root, cache, { recover: true });
  assert.ok(site.files.get(index).toString().endsWith('old'));
});

test('HTML activation failure restores old CSS and both HTML files including ambiguous rename', async t => {
  const site = remote();
  const cache = temporary(t);
  await deploySite(site, build(), root, cache);
  const old = new Map(site.files);
  const rename = site.posixRename;
  site.posixRename = async (from, to) => {
    await rename(from, to);
    if (to === index) {
      site.posixRename = rename;
      throw new Error('rename timed out');
    }
  };
  await assert.rejects(deploySite(site, build('new'), root, cache), /rename timed out/);
  for (const name of [css, index, changelog]) assert.deepEqual(site.files.get(name), old.get(name));
  assert.ok(!site.dirs.has(lock));
});

test('journal survives lost connection and can only restore our own changes', async t => {
  const site = remote();
  const cache = temporary(t);
  await deploySite(site, build(), root, cache);
  const old = site.files.get(css);
  const rename = site.posixRename;
  site.posixRename = async (from, to) => {
    await rename(from, to);
    site.client.failure = 'protocol';
    throw new Error('disconnected');
  };
  await assert.rejects(deploySite(site, build('new'), root, cache), /incomplete rollback/);
  await assert.rejects(deploySite(site, build(), root, cache), /Interrupted release/);
  delete site.client.failure;
  site.posixRename = rename;
  const recover = opts => deploySite(site, null, root, cache, { ...opts, recover: true });
  const updated = site.files.get(css);
  site.files.set(css, Buffer.from('outside edit'));
  await assert.rejects(recover(), /Later change/);
  site.files.set(css, updated);
  site.writes.length = 0;
  await recover({ dryRun: true });
  assert.deepEqual(site.writes, []);
  await recover();
  assert.deepEqual(site.files.get(css), old);
  await deploySite(site, build(), root, cache);
});

for (const full of [false, true]) test('recovery stops if another machine replaced a previously unchanged entry, full: ' + full, async t => {
  const site = remote();
  const cache = temporary(t);
  await deploySite(site, build(), root, cache);
  const change = { ...build(), assets: build('new').assets };
  const rename = site.posixRename;
  site.posixRename = async (from, to) => {
    await rename(from, to);
    site.sftp = undefined;
    throw new Error('disconnected');
  };
  await assert.rejects(deploySite(site, change, root, cache, { full }), /incomplete rollback/);
  const next = remote();
  next.files.set(css, site.files.get(css));
  next.files.set(index, Buffer.from('new release from another machine'));
  next.files.set(changelog, site.files.get(changelog));
  for (const dryRun of [true, false]) {
    await assert.rejects(deploySite(next, null, root, cache, { full, dryRun, recover: true }), /Later change.*index.html/);
  }
  assert.deepEqual(next.writes.map(([op]) => op), ['lock', 'unlock']);
});

test('rollback uses two distinct successful snapshots and validates local objects', async t => {
  const site = remote();
  const cache = temporary(t);
  await deploySite(site, build(), root, cache);
  const old = site.files.get(css);
  await deploySite(site, build('new'), root, cache);
  await deploySite(site, build('new'), root, cache);
  await deploySite(site, null, root, cache, { rollback: true });
  assert.deepEqual(site.files.get(css), old);
  site.files.set(css, Buffer.from('other workstation'));
  await assert.rejects(deploySite(site, null, root, cache, { rollback: true }), /no longer matches/);
  site.files.set(css, old);
  fs.writeFileSync(path.join(cache, digest(build('new').assets[0].bytes)), 'bad');
  await assert.rejects(deploySite(site, null, root, cache, { rollback: true }), /corrupt/);
  assert.deepEqual(site.files.get(css), old);
});

for (const sftpOnly of [false, true]) test('rollback protects previous-only assets, SFTP only: ' + sftpOnly, async t => {
  const site = remote();
  const cache = temporary(t);
  const first = build();
  const second = build('new');
  const retained = root + '/assets/a.css';
  first.assets.push({ name: 'assets/a.css', bytes: Buffer.from('a{}'), hash: digest('a{}') });
  second.assets.push({ name: 'assets/b.css', bytes: Buffer.from('b{}'), hash: digest('b{}') });
  await deploySite(site, first, root, cache);
  await deploySite(site, second, root, cache);
  if (sftpOnly) site.client.failure = 'missing';
  const rollback = (dryRun, report) => deploySite(site, null, root, cache, { rollback: true, dryRun }, report);

  site.writes.length = 0;
  site.files.set(retained, Buffer.from('x{}'));
  await assert.rejects(rollback(true), /no longer matches.*assets\/a.css/);
  await assert.rejects(rollback(false), /no longer matches.*assets\/a.css/);
  assert.equal(site.files.get(retained).toString(), 'x{}');
  assert.deepEqual(site.writes.map(([op]) => op), ['lock', 'unlock']);

  site.files.set(retained, Buffer.from('a{}'));
  await rollback(true, summary => {
    assert.equal(summary.entries.find(e => e.name === 'assets/a.css').status, 'reuse');
  });
  site.files.delete(retained);
  await rollback(false);
  assert.equal(site.files.get(retained).toString(), 'a{}');
  assert.equal(site.files.get(root + '/assets/b.css').toString(), 'b{}');
});

test('actual read-only Python verifier handles Unicode, missing files and non-files', t => {
  const folder = temporary(t);
  const script = fileURLToPath(new URL('../scripts/deploy-hashes.py', import.meta.url));
  const run = names => spawnSync(process.platform === 'win32' ? 'python' : 'python3', ['-I', '-B', script], {
    input: JSON.stringify({ root: folder, locked: false, names }), encoding: 'utf8',
  });
  fs.writeFileSync(path.join(folder, '日花.txt'), 'sample');
  const result = run(['日花.txt', 'missing']);
  if (result.error?.code === 'ENOENT') return t.skip('Python unavailable');
  if (result.error) throw result.error;
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(JSON.parse(result.stdout), [['日花.txt', digest('sample')], ['missing', null]]);
  fs.mkdirSync(path.join(folder, 'directory'));
  assert.equal(run(['directory']).status, 42);
  assert.equal(run(['../file']).status, 42);
  if (process.platform !== 'win32') {
    fs.symlinkSync('日花.txt', path.join(folder, 'link'));
    assert.equal(run(['link']).status, 42);
  }
});
