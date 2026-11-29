// Workers-specific packaging. Keep Pages fallback rules in source for the existing Pages project.
import { readFile, unlink } from 'node:fs/promises';
import assert from 'node:assert/strict';
import './prepare_staging_hosting.mjs';

const config = JSON.parse(await readFile('wrangler.jsonc', 'utf8'));
assert.equal(config.name, 'awaaz-e-awam');
assert.equal(config.assets.directory, './dist');
assert.equal(config.assets.not_found_handling, 'single-page-application');
const redirects = await readFile('dist/_redirects', 'utf8');
assert.match(redirects.trim(), /^\/\*\s+\/index\.html\s+200$/, 'Unexpected redirect rules; review instead of deleting.');
await unlink('dist/_redirects');
console.log('Workers package: redundant Pages SPA fallback removed; native SPA routing and security headers retained.');
