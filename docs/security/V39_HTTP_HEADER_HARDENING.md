# V39 HTTP response hardening (candidate, not release approval)

Baseline: c3a9784a8f279fdcc91af5153c0e596325f057af. Changes are isolated to this feature branch; no deployment or hosted database write.

The shared policy is used by production and staging static-header generators and Vite preview. Script execution is restricted to the same origin; framing and plugins are denied; API and WebSocket sources are scoped to the configured backend origin. Static candidates require VITE_SUPABASE_URL from the production build environment, with an HTTPS origin. The preview policy also permits explicitly configured loopback HTTP backend origins for disposable local tests. Keep the build and preview environment identical.

Camera and GPS remain permitted for the same origin; microphone is disabled. Inline styles, Google Fonts, HTTPS images and blob previews are allowed for existing UI compatibility. COOP uses same-origin-allow-popups for authentication compatibility. COEP is deliberately not enforced pending evidence/resource compatibility; CORP applies to the frontend responses, not independently hosted Supabase evidence. Do not weaken the script policy to silence errors without reviewing the actual resource. No HSTS on local HTTP; evaluate HTTPS deployment separately.

The Vite development telemetry bridge is development-only, and is not used by preview/static hosting. Never expose the development server publicly. The preview host allowlist includes host.docker.internal for local Docker audit; this is not an authorization mechanism.

## Verification
- Node policy tests: `node --test scripts/security-headers.node-check.mjs`.
- Full tests, lint, build and real-browser verification remain required. Use only the disposable local backend for the local audit.
- Serve the build using `npm run preview -- --host 0.0.0.0 --port 5173 --strictPort` on a trusted, isolated network; stop the old dev server first. Review actual headers and use a fresh browser profile, including login, OAuth, camera/GPS, private evidence, fonts, maps and all four roles. Then repeat the passive ZAP scan and retain the before/after reports.
- Static hosting generators must be checked against the actual final hosting platform; they do not deploy. Noindex rules are preserved and are not authorization.
- The policy tests check generated strings and input validation, not browser behavior or deployment. Remaining findings are not waived, and no claim of complete security is made.
