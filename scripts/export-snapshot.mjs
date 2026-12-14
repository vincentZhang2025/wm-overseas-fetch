// Exports every Redis key matching the patterns in WM_EXPORT_PATTERNS (comma
// separated) as one JSON snapshot. Written for the CI runner: values are copied
// verbatim because the local install replays them unchanged.
import { writeFileSync, mkdirSync } from 'node:fs';

const REST_URL = process.env.WM_LOCAL_REST_URL || 'http://127.0.0.1:8080';
const TOKEN = process.env.WM_LOCAL_REST_TOKEN || 'ci-token';
const patterns = (process.env.WM_EXPORT_PATTERNS || 'market:*')
  .split(',')
  .map((p) => p.trim())
  .filter(Boolean);

async function cmd(args) {
  const res = await fetch(REST_URL, {
    method: 'POST',
    headers: { Authorization: `Bearer ${TOKEN}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(args),
    signal: AbortSignal.timeout(20000),
  });
  const data = await res.json();
  if (data.error) throw new Error(`${args[0]} failed: ${data.error}`);
  return data.result;
}

const keys = [];
for (const pattern of patterns) {
  let cursor = '0';
  const before = keys.length;
  do {
    const page = await cmd(['SCAN', cursor, 'MATCH', pattern, 'COUNT', '200']);
    cursor = String(page[0]);
    for (const k of page[1]) if (!keys.includes(k)) keys.push(k);
  } while (cursor !== '0');
  console.log(`pattern ${pattern}: +${keys.length - before} keys`);
}

const values = {};
const ttls = {};
let bytes = 0;
for (const key of keys) {
  const value = await cmd(['GET', key]);
  if (value === null) continue;
  values[key] = value;
  bytes += String(value).length;
  ttls[key] = Number(await cmd(['TTL', key])) || 0;
}

const snapshot = {
  generatedAt: new Date().toISOString(),
  source: 'github-actions',
  patterns,
  keys: values,
  ttl: ttls,
};

mkdirSync('data', { recursive: true });
const out = JSON.stringify(snapshot);
writeFileSync(process.env.WM_SNAPSHOT_FILE || 'data/wm-market-snapshot.json', out, 'utf8');
console.log(`exported ${Object.keys(values).length} keys, ${bytes} value bytes, ${out.length} total bytes`);