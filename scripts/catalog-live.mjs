import { appendFileSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';

const names = ['meta.json', 'catalog.json', 'health.json'];
const tokenEndpoint = 'https://api.cloudflare.com/client/v4/user/tokens/verify';

/** Never emit provider responses, credential identifiers or environment values.
 * @param {string} token
 * @param {typeof fetch} request
 * @param {number} now
 */
export async function checkDeploymentToken(token, request = fetch, now = Date.now()) {
  if (!token) throw new Error('Missing deployment credential.');
  const response = await request(tokenEndpoint, {
    headers: { Authorization: `Bearer ${token}` }, redirect: 'error', signal: AbortSignal.timeout(10_000)
  });
  if (!response.ok) throw new Error('Token verification failed.');
  const { success, result } = await response.json();
  const expires = Date.parse(result?.expires_on);
  if (success !== true || result?.status !== 'active' || !Number.isFinite(expires) || expires <= now) {
    throw new Error('A current, expiring deployment token is required.');
  }
  return Math.floor((expires - now) / 86_400_000);
}

/** Use the public origin only. Credentials never enter this process in CI.
 * @param {string} sha
 * @param {typeof fetch} request
 * @param {(name:string) => Buffer} expected
 */
export async function liveSnapshotMatches(sha, request = fetch, expected = name => readFileSync('static/data/' + name)) {
  if (!/^[0-9a-f]{40}(?![\s\S])/.test(sha)) throw new Error('Missing commit identity.');
  const signal = AbortSignal.timeout(15_000);
  for (const name of names) {
    const response = await request(`https://shelfgobl.in/data/${name}?verify=${sha}`, {
      redirect: 'error', cache: 'no-store', signal
    });
    if (!response.ok || !expected(name).equals(Buffer.from(await response.arrayBuffer()))) return false;
  }
  return true;
}

/** @param {string} text */
function record(text) {
  console.log(text);
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, text + '\n');
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const mode = process.argv[2];
  try {
    if (mode === 'credential') {
      const days = await checkDeploymentToken(process.env.CLOUDFLARE_API_TOKEN ?? '');
      record(`Cloudflare verified the deployment token. ${days} full days remain.`);
      if (days <= 45) record('::warning::Renew the Shelf Goblin Cloudflare deployment token within the remaining lifetime.');
    } else if (mode === 'snapshot') {
      const sha = process.env.CATALOG_DEPLOY_SHA ?? '';
      let matched = false;
      for (const wait of [0, 3000, 7000, 15000]) {
        if (wait) await delay(wait);
        try { matched = await liveSnapshotMatches(sha); } catch { /* Retry transient origin errors within the job budget. */ }
        if (matched) break;
      }
      if (!matched) throw new Error('Unconfirmed snapshot.');
      record('The live catalog, health report and metadata match this commit byte for byte.');
    } else throw new Error('Unknown mode.');
  } catch {
    record(mode === 'credential'
      ? '::error::Cloudflare could not verify a current deployment token. Check service status, expiry and permissions before retrying the deploy job.'
      : '::error::The expected snapshot could not be verified at shelfgobl.in. Check deployment and propagation before retrying. No new acquisition is needed.');
    process.exitCode = 1;
  }
}
