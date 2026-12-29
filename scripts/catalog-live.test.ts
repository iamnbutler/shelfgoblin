import { afterEach, beforeEach, describe, it, expect, vi } from 'vitest';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { checkDeploymentToken, liveSnapshotMatches, verifyLiveSnapshot } from './catalog-live.mjs';

const sha = 'c'.repeat(40);
const fixed = Date.parse('2026-12-27T00:00:00Z');
describe('unattended credentials and live verification', () => {
  it('issues short-lived tokens only after the window gate and separates the credentials', () => {
    const workflow = readFileSync('.github/workflows/catalog-refresh.yml', 'utf8');
    expect(workflow).not.toContain('secrets.CATALOG_DATA_TOKEN');
    const [verify, rest] = workflow.split('\n  refresh:\n');
    const [refresh, deploy] = rest.split('\n  deploy:\n');
    for (const [job, level] of [[verify, 'read'], [refresh, "${{ inputs.task == 'republish' && 'read' || 'write' }}"]]) {
      const step = job.split('      - name: Mint one-hour producer access')[1].split('\n\n')[0];
      expect(step).toContain("if: steps.window.outputs.allowed == 'true'");
      expect(step).toMatch(/actions\/create-github-app-token@[0-9a-f]{40}/);
      expect(step).toContain('repositories: shelfgoblin-data\n');
      expect(step).toContain('permission-contents: ' + level);
      expect(job.match(/secrets.CATALOG_APP_PRIVATE_KEY/g)).toHaveLength(1);
      expect(job).toContain('token: ${{ steps.producer_access.outputs.token }}');
      expect(job).not.toContain('persist-credentials: true');
    }
    expect(refresh).toContain('args+=(--from-checkpoint)');
    expect(refresh).toContain("inputs.task == 'republish' || inputs.no_enrich");
    expect(refresh).toContain("inputs.task != 'republish' && secrets.HARDCOVER_API_TOKEN");
    for (const secret of ['OPENAI_API_KEY', 'TYPESAFE_API_KEY']) {
      expect(refresh).toContain("(github.event_name == 'schedule' || (inputs.task == 'refresh' && !inputs.no_enrich)) && secrets." + secret);
    }
    for (const job of [refresh, deploy]) {
      for (const line of job.split('\n').filter(line=>line.includes('inputs.allow_outside_window')))
        expect(line).toContain("inputs.task == 'refresh' && inputs.allow_outside_window");
    }
    expect(deploy).not.toMatch(/CATALOG_APP_|producer_access/);
    const [before, after] = deploy.split('      - name: Confirm the live reader');
    expect(before.indexOf('catalog-live.mjs credential')).toBeGreaterThan(before.indexOf('npm run build'));
    expect(before.indexOf('catalog-live.mjs credential')).toBeLessThan(before.indexOf('catalog-deploy.mjs guard'));
    expect(after).not.toContain('secrets.');
    expect(after).toContain('timeout-minutes: 2');
    expect(after).toContain('catalog-live.mjs snapshot');
  });
  it('checks the token against the fixed provider endpoint and calculates whole days left', async () => {
    const request = vi.fn(async () => Response.json({ success: true, result: { status: 'active', expires_on: '2027-01-01T01:00:00Z' } }));
    expect(await checkDeploymentToken('fake', request, fixed)).toBe(5);
    expect(request).toHaveBeenCalledWith('https://api.cloudflare.com/client/v4/user/tokens/verify',
      expect.objectContaining({ redirect: 'error', headers: { Authorization: 'Bearer fake' } }));
  });
  it.each([['disabled','2027-01-01'],['active','2026-12-27'],['expired','2026-12-18'],['active',undefined]])
    ('rejects an invalid credential (%s, %s)', async (status, expires_on) => {
      await expect(checkDeploymentToken('fake', async () => Response.json({ success:true, result:{ status, expires_on } }), fixed)).rejects.toThrow();
    });
  it('rejects a mixed live generation and accepts three exact byte matches', async () => {
    const expected = (name:string) => Buffer.from(name);
    const request = async (url: RequestInfo | URL) => new Response(new URL(String(url)).pathname.split('/').pop());
    expect(await liveSnapshotMatches(sha, request, expected)).toBe(true);
    expect(await liveSnapshotMatches(sha, request, name => expected(name === 'health.json' ? 'stale' : name))).toBe(false);
    expect(await liveSnapshotMatches(sha, async () => new Response(null,{ status: 503 }), expected)).toBe(false);
    await expect(liveSnapshotMatches(sha + '\n', request, expected)).rejects.toThrow();
  });
});

const files = ['meta.json', 'catalog.json', 'health.json'];
const bytes = (name: string) => Buffer.from(name + '\n');
const good = (name: string) => new Response(name + '\n');
const secret = 'PRIVATE-HEADER-OR-BODY\n::error::injected https://example.org/?token=PRIVATE';

describe('post-deployment observation', () => {
  beforeEach(() => { vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] }); });
  afterEach(() => { vi.useRealTimers(); });

  async function observe(reply: (name: string, attempt: number, signal: AbortSignal) => Response | Promise<Response>,
    commit = sha, expected = bytes) {
    const messages: string[] = [], urls: URL[] = [], signals: AbortSignal[] = [];
    let attempts = 0;
    const request: typeof fetch = async (input, init) => {
      const url = new URL(String(input)), name = url.pathname.split('/').at(-1)!;
      if (name === 'meta.json') attempts++;
      urls.push(url);
      signals.push(init!.signal!);
      return reply(name, attempts, init!.signal!);
    };
    const started = performance.now();
    const result = verifyLiveSnapshot(commit, { request, expected, report: (line: string) => messages.push(line) });
    await vi.runAllTimersAsync();
    const ok = await result;
    expect(vi.getTimerCount()).toBe(0);
    expect(messages.join('\n')).not.toMatch(/PRIVATE|injected|https?:|[a-f0-9]{40}/);
    expect(messages.length).toBeLessThanOrEqual(9);
    for (const line of messages) expect(line).toMatch(
      /^Live check attempt=\d file=(?:meta\.json|catalog\.json|health\.json|none) status=(?:[1-5]xx|none|other) reason=[a-z-]+ elapsed=\d{1,6}ms$/
    );
    return { ok, messages, urls, signals, attempts, elapsed: performance.now() - started };
  }

  it.each(['status', 'transport', 'bytes'])('recovers from %s after the old 26-second window', async fault => {
    const result = await observe(name => {
      if (performance.now() >= 50_000) return good(name);
      if (fault === 'transport') throw new Error(secret);
      if (fault === 'status') return new Response(secret, { status: 503, headers: { 'X-Private': 'PRIVATE' } });
      return new Response(secret);
    });
    expect(result.ok).toBe(true);
    expect(result.elapsed).toBeGreaterThanOrEqual(50_000);
    expect(result.elapsed).toBeLessThan(100_000);
    expect(result.messages).toHaveLength(result.attempts - 1);
    expect(result.messages[0]).toContain('attempt=1 file=meta.json status=' +
      ({ status: '5xx reason=http', transport: 'none reason=transport', bytes: '2xx reason=bytes' }[fault]));
    expect(new Set(result.urls.map(url => url.href)).size).toBe(result.urls.length);
    for (const url of result.urls) {
      expect(url.origin).toBe('https://shelfgobl.in');
      expect(url.searchParams.get('verify')).toBe(sha);
    }
    expect(result.urls.slice(-3).map(url => url.pathname)).toEqual(files.map(name => '/data/' + name));
  });

  it('cannot combine good files from different generations', async () => {
    const result = await observe((name, attempt) =>
      name === files[attempt % 3] ? new Response(name) : good(name));
    expect(result.ok).toBe(false);
    expect(result.attempts).toBe(9);
    expect(result.messages).toHaveLength(9);
    expect(result.elapsed).toBe(95_000);
    for (const [index, message] of result.messages.entries())
      expect(message).toContain('file=' + files[(index + 1) % 3] + ' status=2xx reason=bytes');
  });

  it('rejects persistent stale bytes even in the last file', async () => {
    const result = await observe(name => name === 'health.json' ? new Response(secret) : good(name));
    expect(result.ok).toBe(false);
    expect(result.urls).toHaveLength(27);
    const probes = result.urls.map(url => url.searchParams.get('probe'));
    expect(new Set(probes).size).toBe(9);
    expect(probes.every((probe, i) => probe && probe === probes[i - i % 3])).toBe(true);
    expect(result.messages.at(-1)).toContain('attempt=9 file=health.json status=2xx reason=bytes elapsed=95000ms');
  });

  it.each([301, 404, 503, 206])('never accepts even matching bytes with HTTP %i', async status => {
    const result = await observe(name => new Response(name + '\n', { status, headers: { Location: 'https://example.org/?token=PRIVATE' } }));
    expect(result.ok).toBe(false);
    expect(result.messages[0]).toContain('status=' + Math.floor(status / 100) + 'xx reason=' + (status === 301 ? 'redirect' : 'http'));
  });

  it('refuses followed redirects and sends no credentials', async () => {
    const request = vi.fn(async (input: RequestInfo | URL) =>
      Object.defineProperty(good(new URL(String(input)).pathname.split('/').at(-1)!), 'redirected', { value: true }));
    expect(await liveSnapshotMatches(sha, request, bytes)).toBe(false);
    expect(request).toHaveBeenCalledOnce();
    expect(request).toHaveBeenCalledWith(expect.any(String), expect.objectContaining({
      redirect: 'error', cache: 'no-store', credentials: 'omit'
    }));
  });

  it('bounds a hung request, aborts it and can recover on a fresh attempt', async () => {
    const result = await observe((name, attempt) => attempt === 1 ? new Promise(() => {}) : good(name));
    expect(result.ok).toBe(true);
    expect(result.signals[0].aborted).toBe(true);
    expect(result.messages).toEqual(['Live check attempt=1 file=meta.json status=none reason=timeout elapsed=15000ms']);
  });

  it('counts body reads and sleeps against the same budget and aborts the last read', async () => {
    const result = await observe(name => {
      const response = good(name);
      if (name === 'catalog.json') response.arrayBuffer = () => new Promise(() => {});
      return response;
    });
    expect(result.ok).toBe(false);
    expect(result.elapsed).toBe(100_000);
    expect(result.messages[0]).toContain('file=catalog.json status=2xx reason=timeout elapsed=15000ms');
    expect(result.messages.at(-1)).toContain('file=catalog.json status=2xx reason=deadline elapsed=100000ms');
    expect(result.signals.at(-1)?.aborted).toBe(true);
  });

  it('rejects a matching generation that finishes too late for the timer callback', async () => {
    let now = 0;
    const clock = vi.spyOn(performance, 'now').mockImplementation(() => now);
    try {
      const result = await observe(name => {
        if (name === 'health.json') now = 100_001;
        return good(name);
      });
      expect(result.ok).toBe(false);
      expect(result.attempts).toBe(1);
      expect(result.messages).toEqual(['Live check attempt=1 file=health.json status=2xx reason=deadline elapsed=100000ms']);
    } finally { clock.mockRestore(); }
  });

  it('recognizes a request timeout without logging the error message', async () => {
    const result = await observe(() => { throw new DOMException(secret, 'TimeoutError'); });
    expect(result.ok).toBe(false);
    expect(result.messages[0]).toContain('status=none reason=timeout');
  });

  it('treats a failed body read as a transport failure and never prints its exception', async () => {
    const result = await observe(name => {
      const response = good(name);
      if (name === 'health.json') response.arrayBuffer = async () => { throw new Error(secret); };
      return response;
    });
    expect(result.ok).toBe(false);
    expect(result.messages[0]).toContain('file=health.json status=2xx reason=transport');
  });

  it.each(['', sha + '\n', sha.toUpperCase(), secret])('refuses an invalid identity without retrying or echoing it %#', async commit => {
    const result = await observe(good, commit);
    expect(result.ok).toBe(false);
    expect(result.urls).toHaveLength(0);
    expect(result.messages).toEqual(['Live check attempt=0 file=none status=none reason=invalid-sha elapsed=0ms']);
  });

  it('fails closed on a missing local file without leaking paths', async () => {
    const result = await observe(good, sha, name => {
      if (name === 'catalog.json') throw new Error(secret);
      return bytes(name);
    });
    expect(result.ok).toBe(false);
    expect(result.urls).toHaveLength(0);
    expect(result.messages).toEqual(['Live check attempt=0 file=catalog.json status=none reason=local-file elapsed=0ms']);
  });
});

it('keeps CLI errors and the step summary bounded even when the summary cannot be written', () => {
  const root = mkdtempSync(join(tmpdir(), 'catalog-live-'));
  try {
    const summary = join(root, 'summary');
    const check = (identity: string, path: string) => {
      const result = spawnSync(process.execPath, [resolve('scripts/catalog-live.mjs'), 'snapshot'], {
        cwd: root, encoding: 'utf8', timeout: 5000,
        env: { PATH: process.env.PATH, HOME: root, CATALOG_DEPLOY_SHA: identity, GITHUB_STEP_SUMMARY: path }
      });
      expect(result.status).toBe(1);
      expect(result.stdout + result.stderr).not.toMatch(/PRIVATE|injected|https?:|[a-f0-9]{40}/);
      expect(result.stdout + result.stderr).not.toContain(root);
      expect(result.stdout).toContain('::error::');
      return result.stdout;
    };
    const output = check(secret, summary);
    expect(output).toContain('reason=invalid-sha');
    expect(readFileSync(summary, 'utf8')).toBe(output);
    expect(check(sha, join(root, 'PRIVATE', 'missing'))).toContain('reason=checkout');
  } finally { rmSync(root, { recursive: true, force: true }); }
});
