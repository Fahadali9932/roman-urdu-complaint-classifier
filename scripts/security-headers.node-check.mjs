import test from 'node:test';
import assert from 'node:assert/strict';
import { buildSecurityHeaders, staticSecurityHeaderLines } from './security-headers.ts';

test('static policy denies inline scripts, framing, plugins and base overrides', () => {
  const headers = buildSecurityHeaders('https://audit.example.invalid');
  const csp = headers['Content-Security-Policy'];
  for (const directive of ["default-src 'self'", "script-src 'self'", "object-src 'none'", "base-uri 'none'", "frame-ancestors 'none'"]) {
    assert.ok(csp.split('; ').includes(directive));
  }
  assert.ok(!csp.includes("'unsafe-eval'"));
  assert.equal(headers['X-Frame-Options'], 'DENY');
  assert.equal(headers['X-Content-Type-Options'], 'nosniff');
  assert.equal(headers['Permissions-Policy'], 'camera=(self), geolocation=(self), microphone=()');
});

test('API and realtime are scoped to the configured backend', () => {
  const csp = buildSecurityHeaders('https://audit.example.invalid')['Content-Security-Policy'];
  assert.ok(csp.split('; ').includes("connect-src 'self' https://audit.example.invalid wss://audit.example.invalid"));
  assert.ok(!csp.includes('*.supabase.co'));
  assert.ok(staticSecurityHeaderLines('https://audit.example.invalid').every(line => line.startsWith('  ')));
});

test('local HTTP backend is preview-only and supports evidence URLs', () => {
  const local = 'http://127.0.0.1:54321';
  assert.throws(() => buildSecurityHeaders(local));
  const csp = buildSecurityHeaders(local, true)['Content-Security-Policy'];
  assert.ok(csp.includes('connect-src \'self\' '+local+' ws://127.0.0.1:54321'));
  assert.ok(csp.split('; ').find(value => value.startsWith('img-src '))?.includes(local));
  assert.throws(() => buildSecurityHeaders('http://example.invalid', true));
});

test('invalid backend values cannot introduce extra sources or header lines', () => {
  for (const value of ['https://user:secret@example.invalid', 'https://example.invalid/a', 'https://example.invalid/?q=1', 'https://example.invalid/#x', 'javascript:alert(1)']) {
    assert.throws(() => buildSecurityHeaders(value));
  }
});

test('unconfigured test policy has no external API permission', () => {
  const csp = buildSecurityHeaders()['Content-Security-Policy'];
  assert.ok(csp.split('; ').includes("connect-src 'self'"));
});
