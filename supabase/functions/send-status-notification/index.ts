// Retired client-facing dispatch endpoint.
// The authenticated database status/closure transactions write to the private outbox.
// Do not deliver email from a browser-supplied complaint ID, recipient, status or note.
// A separately authorized server-only worker can consume the outbox when configured.
// This compatibility response performs no DB reads, writes or provider calls.
const headers = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Cache-Control": "no-store",
  "Content-Type": "application/json",
};
const json = (body: unknown, status: number) => new Response(JSON.stringify(body), { status, headers });
Deno.serve((req: Request) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers });
  if (req.method !== "POST") return json({ error: "Method not allowed." }, 405);
  if (!/^Bearer\s+\S+$/i.test(req.headers.get("Authorization") || "")) {
    return json({ error: "Authentication required." }, 401);
  }
  return json({ error: "Direct notification dispatch is retired.", code: "OUTBOX_ONLY", delivered: false }, 410);
});
