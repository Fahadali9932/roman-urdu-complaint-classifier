import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const arg = process.argv[2];
if (!arg) throw new Error('Pass an existing disposable temporary directory initialized with supabase init');
const workspace = fs.realpathSync(arg);
const tmp = fs.realpathSync(tmpdir());
const relative = path.relative(tmp, workspace);
if (!relative || relative.startsWith('..') || path.isAbsolute(relative) ||
    workspace === root || workspace.startsWith(root + path.sep)) throw new Error('Refusing non-temporary or repository workspace');
const supabase = path.join(workspace, 'supabase');
if (!fs.existsSync(path.join(supabase, 'config.toml')) ||
    ['project-ref','pooler-url'].some(name=>fs.existsSync(path.join(supabase,'.temp',name)))) {
  throw new Error('Initialize an unlinked disposable workspace first');
}
const migrations = path.join(supabase, 'migrations');
fs.mkdirSync(migrations, { recursive: true });
if (fs.readdirSync(migrations).length) throw new Error('Disposable migrations directory must be empty');
const manifest = JSON.parse(fs.readFileSync(path.join(root, 'docs/database-recovery/manifest.json'), 'utf8'));
const inventory = manifest.staging_inventory;
if (inventory.length !== 57 || new Set(inventory.map(r => r.version)).size !== 57) throw new Error('Unexpected inventory');
const candidates = inventory.filter(r => r.kind === 'metadata_only_candidate');
if (candidates.map(r=>r.version).sort().join(',') !== '20261205000000,20261206000000') throw new Error('Unexpected candidate records');
const exact = inventory.filter(r => r.kind !== 'metadata_only_candidate').sort((a,b)=>a.version.localeCompare(b.version));
const insertion = exact.findIndex(r=>r.version === '20261128071733');
if (insertion < 0) throw new Error('Missing V23 anchor');
const ordered = [...exact.slice(0,insertion), ...candidates.sort((a,b)=>a.version.localeCompare(b.version)), ...exact.slice(insertion)];
const plan = [];
for (const record of ordered) {
  const source = path.resolve(root, record.canonical_path);
  if (!source.startsWith(root + path.sep)) throw new Error('Unsafe source path');
  const bytes = fs.readFileSync(source);
  const blob = createHash('sha1').update(Buffer.from('blob ' + bytes.length + '\0')).update(bytes).digest('hex');
  if (blob !== record.git_blob_sha || (record.md5 && createHash('md5').update(bytes).digest('hex') !== record.md5)) throw new Error('Source checksum mismatch: ' + record.version);
  const timestamp = record.canonical_version;
  if (!/^\d{14}$/.test(timestamp)) throw new Error('Invalid canonical version');
  if (!/^[a-zA-Z0-9_]+$/.test(record.name)) throw new Error('Unexpected migration name');
  const filename = path.basename(record.canonical_path);
  if (filename !== timestamp + '_' + record.name + '.sql') throw new Error('Canonical filename mismatch');
  fs.writeFileSync(path.join(migrations,filename),bytes,{flag:'wx'});
  plan.push({filename,journal_version:record.version,source:record.canonical_path,kind:record.kind});
}
fs.writeFileSync(path.join(workspace,'candidate-replay-plan.json'),JSON.stringify(plan,null,2)+'\n',{flag:'wx'});
console.log('Prepared ' + plan.length + ' candidate migrations in disposable workspace only.');
console.log('Canonical files are copied exactly; linked environments are not touched.');
