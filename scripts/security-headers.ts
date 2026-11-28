// Shared security headers for static hosting and production-like preview.
export function buildSecurityHeaders(backendUrl = '', allowLocalBackend = false): Record<string, string> {
  const connect = ["'self'"];
  const images = ["'self'", 'data:', 'blob:', 'https:'];
  if (backendUrl) {
    const url = new URL(backendUrl);
    const loopback = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
    const local = allowLocalBackend && loopback && url.protocol === 'http:';
    if ((!local && (url.protocol !== 'https:' || loopback)) ||
        url.username || url.password || url.search || url.hash || url.pathname !== '/') {
      throw new Error('Invalid backend origin for security headers.');
    }
    connect.push(url.origin, (url.protocol === 'https:' ? 'wss://' : 'ws://') + url.host);
    if (local) images.push(url.origin);
  }

  return {
    'Content-Security-Policy': [
      "default-src 'self'",
      "script-src 'self'",
      "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
      "font-src 'self' data: https://fonts.gstatic.com",
      'img-src ' + images.join(' '),
      'connect-src ' + connect.join(' '),
      "media-src 'self' blob: data:",
      "worker-src 'self' blob:",
      "manifest-src 'self'",
      "object-src 'none'",
      "base-uri 'none'",
      "frame-ancestors 'none'",
      "frame-src 'none'",
      "form-action 'self'",
    ].join('; '),
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    'Permissions-Policy': 'camera=(self), geolocation=(self), microphone=()',
    'Cross-Origin-Opener-Policy': 'same-origin-allow-popups',
    'Cross-Origin-Resource-Policy': 'same-origin',
  };
}

export function staticSecurityHeaderLines(backendUrl = ''): string[] {
  return Object.entries(buildSecurityHeaders(backendUrl)).map(([name, value]) => '  ' + name + ': ' + value);
}
