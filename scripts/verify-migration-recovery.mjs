import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';

const root = process.cwd();
const manifest = JSON.parse(fs.readFileSync(path.join(root, 'docs/database-recovery/manifest.json'), 'utf8'));
const records = manifest.staging_inventory;
if (!Array.isArray(records) || records.length !== 57 || new Set(records.map(x => x.version)).size !== 57) {
  throw new Error('Expected 57 distinct staging journal records');
}
let exact = 0, candidates = 0;
for (const record of records) {
  const file = path.resolve(root, record.repo_path);
  if (!file.startsWith(root + path.sep)) throw new Error('Unsafe inventory path: ' + record.repo_path);
  const bytes = fs.readFileSync(file);
  const git = createHash('sha1').update(Buffer.from('blob ' + bytes.length + '\0')).update(bytes).digest('hex');
  if (git !== record.git_blob_sha) throw new Error('Git blob mismatch: ' + record.version);
  if (record.kind === 'metadata_only_candidate') {
    if (record.md5 !== null) throw new Error('Unexpected candidate checksum');
    candidates++;
    continue;
  }
  if (createHash('md5').update(bytes).digest('hex') !== record.md5) throw new Error('Staging journal MD5 mismatch: ' + record.version);
  exact++;
}
if (exact !== 55 || candidates !== 2) throw new Error('Unexpected recovery inventory totals');
console.log('Verified 55 exact staging SQL files and 2 historical source candidates (execution parity unverified).');
