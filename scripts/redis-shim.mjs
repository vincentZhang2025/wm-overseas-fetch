// Minimal Upstash-REST-compatible shim for the CI runner only.
//
// The published proxy pins EVAL to a fixed script allowlist, which rejects
// @upstash/ratelimit's Lua. On an ephemeral runner holding a throwaway Redis
// with no persistence, that pin buys nothing — this shim forwards any command
// so the app can build a digest end to end. Never deploy this anywhere.
import { createServer } from 'node:http';
import { createClient } from 'redis';

const TOKEN = process.env.SHIM_TOKEN || 'ci-token';
const PORT = Number(process.env.SHIM_PORT || 8080);
const client = createClient({ url: process.env.SHIM_REDIS_URL || 'redis://127.0.0.1:6379' });
await client.connect();

function run(args) {
  return client.sendCommand(args.map((a) => String(a)));
}

createServer((req, res) => {
  const send = (code, body) => {
    res.writeHead(code, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(body));
  };
  if (req.headers.authorization !== `Bearer ${TOKEN}`) return send(401, { error: 'unauthorized' });
  if (req.method !== 'POST') return send(405, { error: 'POST only' });

  let raw = '';
  req.on('data', (c) => { raw += c; });
  req.on('end', async () => {
    try {
      const body = JSON.parse(raw || '[]');
      // Upstash pipeline form: [[cmd...], [cmd...]]
      if (Array.isArray(body[0])) {
        const results = [];
        for (const cmd of body) results.push({ result: await run(cmd) });
        return send(200, results);
      }
      send(200, { result: await run(body) });
    } catch (err) {
      send(200, { error: String(err && err.message ? err.message : err) });
    }
  });
}).listen(PORT, '127.0.0.1', () => console.log(`shim on ${PORT}`));