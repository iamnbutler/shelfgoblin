import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { appendFileSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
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

// Leave 20 seconds of the two-minute step for process startup and reporting.
const budgetMs = 100_000;
const requestMs = 15_000;
const waits = [0, 3000, 7000, 10000, 15000, 15000, 15000, 15000, 15000];
const commit = /^[0-9a-f]{40}(?![\s\S])/;

/** All three matches must come from this pass. Only fixed labels leave it.
 * @param {string} sha
 * @param {typeof fetch} request
 * @param {{name: string, bytes: Buffer}[]} files
 * @param {number} deadline
 */
async function compareSnapshot(sha, request, files, deadline) {
  const probe = randomUUID();
  for (const { name, bytes } of files) {
    const now = performance.now();
    if (now >= deadline) return { name, status: 'none', reason: 'deadline' };
    const until = Math.min(now + requestMs, deadline);
    const controller = new AbortController();
    let status = 'none', reason = '';
    /** @type {ReturnType<typeof setTimeout> | undefined} */
    let timer;
    // Race both headers and body. Even an unresponsive stream must not
    // prevent the CLI from finishing and writing its diagnostic.
    /** @type {Promise<never>} */
    const timeout = new Promise((_, reject) => {
      timer = setTimeout(() => { controller.abort(); reject(); }, Math.ceil(until - now));
    });
    try {
      const response = await Promise.race([request(
        'https://shelfgobl.in/data/' + name + '?verify=' + sha + '&probe=' + probe,
        { redirect: 'error', cache: 'no-store', credentials: 'omit', signal: controller.signal }
      ), timeout]);
      const code = response.status;
      status = Number.isInteger(code) && code >= 100 && code < 600 ? Math.floor(code / 100) + 'xx' : 'other';
      if (response.redirected || status === '3xx' || response.type === 'opaqueredirect') reason = 'redirect';
      else if (!response.ok || code !== 200) reason = 'http';
      else if (!bytes.equals(Buffer.from(await Promise.race([response.arrayBuffer(), timeout])))) reason = 'bytes';
    } catch (error) {
      reason = error instanceof DOMException && error.name === 'TimeoutError' ? 'timeout' : 'transport';
    } finally {
      clearTimeout(timer);
    }
    // Synchronous reads or comparisons can finish before a due timer runs.
    const finished = performance.now();
    if (finished >= deadline) reason = 'deadline';
    else if (controller.signal.aborted || finished >= until) reason = 'timeout';
    if (reason) {
      controller.abort();
      return { name, status, reason };
    }
  }
}

/** Single-pass check for callers that don't need retries.
 * @param {string} sha
 * @param {typeof fetch} request
 * @param {(name:string) => Buffer} expected
 */
export async function liveSnapshotMatches(sha, request = fetch, expected = name => readFileSync('static/data/' + name)) {
  if (typeof sha !== 'string' || !commit.test(sha)) throw new Error('Missing commit identity.');
  const files = names.map(name => ({ name, bytes: expected(name) }));
  return !(await compareSnapshot(sha, request, files, performance.now() + requestMs));
}

/** @param {string} sha
 * @param {{request?: typeof fetch, expected?: (name: string) => Buffer, report?: (line: string) => void}} options
 */
export async function verifyLiveSnapshot(sha, { request = fetch, expected, report = record } = {}) {
  const start = performance.now(), deadline = start + budgetMs;
  /** @param {number} attempt @param {string} name @param {string} status @param {string} reason */
  function failure(attempt, name, status, reason) {
    const elapsed = Math.min(budgetMs, Math.floor(performance.now() - start));
    report('Live check attempt=' + attempt + ' file=' + name + ' status=' + status + ' reason=' + reason + ' elapsed=' + elapsed + 'ms');
    return false;
  }
  if (typeof sha !== 'string' || !commit.test(sha)) return failure(0, 'none', 'none', 'invalid-sha');
  if (!expected) {
    try {
      const head = execFileSync('git', ['rev-parse', 'HEAD'], { stdio: ['ignore', 'pipe', 'ignore'], timeout: 5000 });
      if (head.toString().trim() !== sha) return failure(0, 'none', 'none', 'checkout');
      execFileSync('git', ['diff', '--quiet', sha, '--', ...names.map(name => 'static/data/' + name)],
        { stdio: 'ignore', timeout: 5000 });
    } catch { return failure(0, 'none', 'none', 'checkout'); }
    expected = name => readFileSync('static/data/' + name);
  }
  const files = [];
  for (const name of names) {
    try { files.push({ name, bytes: expected(name) }); }
    catch { return failure(0, name, 'none', 'local-file'); }
  }
  for (const [index, wait] of waits.entries()) {
    if (wait && performance.now() + wait >= deadline) break;
    if (wait) await new Promise(resolve => setTimeout(resolve, wait));
    const miss = await compareSnapshot(sha, request, files, deadline);
    if (!miss) return true;
    failure(index + 1, miss.name, miss.status, miss.reason);
    if (miss.reason === 'deadline') break;
  }
  return false;
}

/** @param {string} text */
function record(text) {
  console.log(text);
  if (!process.env.GITHUB_STEP_SUMMARY) return;
  try { appendFileSync(process.env.GITHUB_STEP_SUMMARY, text + '\n'); }
  catch {
    if (!process.exitCode) console.error('::error::Could not write the catalog step summary.');
    process.exitCode = 1;
  }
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
      if (!await verifyLiveSnapshot(sha)) throw new Error('Unconfirmed snapshot.');
      record('The live catalog, health report and metadata match this commit byte for byte.');
    } else throw new Error('Unknown mode.');
  } catch {
    record(mode === 'credential'
      ? '::error::Cloudflare could not verify a current deployment token. Check service status, expiry and permissions before retrying the deploy job.'
      : '::error::The expected snapshot could not be verified at shelfgobl.in. Check deployment and propagation before retrying. No new acquisition is needed.');
    process.exitCode = 1;
  }
}
