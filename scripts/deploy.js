import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import SftpClient from 'ssh2-sftp-client';
import { createPlan, resolveConfig } from './deploy-plan.mjs';
import { deploySite, options, snapshotDir } from './deploy-release.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const opts = options(process.argv.slice(2));
const configPath = [path.join(root, 'deploy.config.json'), path.join(root, 'scripts/deploy.config.json')].find(p => fs.existsSync(p));
const config = resolveConfig(configPath ? JSON.parse(fs.readFileSync(configPath, 'utf8')) : {});
const plan = opts.rollback || opts.recover ? null : createPlan(path.join(root, 'dist'));
const { remoteDir, keyFile, password, ...connection } = config;
const auth = keyFile ? { privateKey: fs.readFileSync(keyFile) } : { password };
console.log('[deploy] SFTP, keep superseded files. Shared emoji and blog index have separate releases.');
function report({ mode, total, uploads, uploadBytes, reused, savedBytes, missing, entries }) {
  if (opts.dryRun) {
    for (const entry of entries) console.log(entry.status, entry.bytes, entry.name);
  }
  console.log('[deploy]', mode, { total, uploads, uploadBytes, reused, savedBytes, missing });
  console.log('[deploy] Upload + verification bytes (excludes backups):', uploadBytes * 2);
}
const sftp = new SftpClient();
try {
  await sftp.connect({ ...connection, ...auth, readyTimeout: 20000 });
  await deploySite(sftp, plan, remoteDir, snapshotDir(root, config), opts, report);
  console.log(opts.dryRun ? '[deploy] Read-only preview. No files changed.' : '[deploy] Release completed.');
} catch (error) {
  console.error('[deploy] Failed:', error.message);
  process.exitCode = 1;
} finally {
  await sftp.end();
}
