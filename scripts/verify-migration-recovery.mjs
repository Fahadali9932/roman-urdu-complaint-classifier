import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';

const root = process.cwd();
const manifest = JSON.parse(fs.readFileSync(path.join(root, 'docs/database-recovery/manifest.json'), 'utf8'));
const records = manifest.staging_inventory;
if (!Array.isArray(records) || records.length !== 59 || new Set(records.map(x => x.version)).size !== 59) {
  throw new Error('Expected 59 distinct staging journal records');
}
let exact = 0, candidates = 0;
for (const record of records) {
  const file = path.resolve(root, record.repo_path);
  if (!file.startsWith(root + path.sep)) throw new Error('Unsafe inventory path: ' + record.repo_path);
  let bytes = fs.readFileSync(file);
  let git = createHash('sha1').update(Buffer.from('blob ' + bytes.length + '\0')).update(bytes).digest('hex');
  if (git !== record.git_blob_sha && bytes.includes(0x0d)) {
    const normalized = Buffer.from(bytes.toString('utf8').replace(/\r\n/g, '\n'));
    const normalizedGit = createHash('sha1').update(Buffer.from('blob ' + normalized.length + '\0')).update(normalized).digest('hex');
    if (normalizedGit === record.git_blob_sha) {
      bytes = normalized;
      git = normalizedGit;
    }
  }
  if (git !== record.git_blob_sha) throw new Error('Git blob mismatch: ' + record.version);
  if (record.kind === 'metadata_only_candidate') {
    if (record.md5 !== null) throw new Error('Unexpected candidate checksum');
    candidates++;
    continue;
  }
  if (createHash('md5').update(bytes).digest('hex') !== record.md5) throw new Error('Staging journal MD5 mismatch: ' + record.version);
  exact++;
}
if (exact !== 57 || candidates !== 2) throw new Error('Unexpected recovery inventory totals');
console.log('Verified 57 exact staging SQL files and 2 historical source candidates (execution parity unverified).');
