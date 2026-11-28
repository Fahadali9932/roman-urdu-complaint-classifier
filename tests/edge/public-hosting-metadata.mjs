import test from 'node:test';
import assert from 'node:assert/strict';
import { publicHostingPlan } from '../../scripts/prepare-public-hosting.mjs';
import { getPortalMetadata, normalizeCitizenOrigin } from '../../src/services/portalMetadata.ts';

const shell='<!doctype html><html><head><title>Default</title><meta name="robots" content="noindex,nofollow,noarchive"/><meta name="description" content="Old"/></head><body><div id="root"></div></body></html>';
const origin='https://citizens.example.org';
test('generates exactly five public pages plus a sitemap, robots and default private headers',()=>{
 const files=publicHostingPlan(shell,origin);
 assert.deepEqual(Object.keys(files).sort(),['_headers','about.html','contact.html','index.html','privacy-policy.html','robots.txt','sitemap.xml','terms-of-use.html']);
 assert.match(files['about.html'],/<link rel="canonical" href="https:\/\/citizens\.example\.org\/about"/);
 assert.match(files['index.html'],/<noscript>/);
 assert.equal((files['sitemap.xml'].match(/<url>/g)||[]).length,5);
 assert.match(files['_headers'],/^\/\*\n  X-Robots-Tag: noindex/);
 assert.equal((files['_headers'].match(/! X-Robots-Tag/g)||[]).length,5);
 for(const route of ['/admin','/department','/dashboard','/track','/submit']){
  assert.ok(!files['sitemap.xml'].includes(route));
  assert.ok(!files['_headers'].includes(origin+route));
  assert.equal(getPortalMetadata(route,origin).canonicalUrl,null);
 }
});
test('rejects insecure, credential-bearing, path-specific or missing origins and indexable input shells',()=>{
 for(const value of ['http://example.org','https://u:p@example.org','https://example.org/path','https://example.org:8443','https://localhost',undefined]){
  assert.throws(()=>publicHostingPlan(shell,value));
 }
 assert.equal(normalizeCitizenOrigin('https://user:pass@example.org'),null);
 assert.throws(()=>publicHostingPlan(shell.replace('noindex,nofollow,noarchive','index,follow'),origin));
});
