import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { catalogAsset } from './catalog-assets';

const site = new URL('https://example.test/books/');
const url = new URL('data/catalog.json?rev=42', site);
const digest = 'a'.repeat(64);
const bytes = new TextEncoder().encode('["🐉"]');
const index = { version: 1, digest, sizes: [4, bytes.length - 4] };
const prefix = new URL('data/parts/catalog.json.', site).href;
const fetcher = (fetch: (r: Request) => Promise<Response>) => ({ fetch }) as unknown as Fetcher;
const request = (extra: RequestInit = {}) => new Request(url, extra);

function service(fail?: 'missing' | 'truncated' | 'network') {
  return vi.fn(async (r: Request) => {
    if (r.url === prefix + 'index.json') return Response.json(index);
    const first = r.url === prefix + digest + '.0.bin';
    if (!first && fail === 'network') throw new Error('transport');
    if (!first && fail === 'missing') return new Response('absent', { status: 404 });
    const data = first ? bytes.slice(0, 4) : bytes.slice(4, fail === 'truncated' ? -1 : undefined);
    return new Response(r.method === 'HEAD' ? null : data, { headers: { 'Content-Length': String(data.length) } });
  });
}

beforeEach(() => vi.stubGlobal('FixedLengthStream', class extends TransformStream {
  constructor(length: number) { super(); expect(length).toBe(bytes.length); }
}));
afterEach(() => vi.unstubAllGlobals());

describe('large snapshot delivery', () => {
  it('streams the exact original bytes, scoped to the same site, without forwarding request data', async () => {
    const load = service();
    const result = await catalogAsset(request({ headers: { Cookie: 'ignored', Range: 'bytes=0-3' } }), site, fetcher(load));
    expect(result.status).toBe(200);
    expect(result.headers.get('Content-Type')).toContain('application/json');
    expect(result.headers.get('ETag')).toBe(`"${digest}"`);
    expect(await result.json()).toEqual(['🐉']);
    expect(load.mock.calls.map(([r]) => r.url)).toEqual(['index.json', digest + '.0.bin', digest + '.1.bin'].map(part => prefix + part));
    for (const [r] of load.mock.calls) {
      expect(r.headers.has('Cookie') || r.headers.has('Range')).toBe(false);
    }
  });
  it('serves HEAD and revalidates an unchanged deployment without downloading parts', async () => {
    const load = service();
    const result = await catalogAsset(request({ method: 'HEAD' }), site, fetcher(load));
    expect(result.status).toBe(200);
    expect(result.headers.get('Content-Length')).toBe(String(bytes.length));
    expect(result.body).toBeNull();
    expect(load.mock.calls.map(([r]) => r.method)).toEqual(['GET', 'HEAD', 'HEAD']);
    load.mockClear();
    const cached = await catalogAsset(request({ headers: { 'If-None-Match': `"${digest}"` } }), site, fetcher(load));
    expect(cached.status).toBe(304);
    expect(load).toHaveBeenCalledOnce();
  });
  it.each(['missing', 'network', 'truncated'] as const)('withholds partial snapshots after a %s part', async failure => {
    const result = await catalogAsset(request(), site, fetcher(service(failure)));
    expect(result.status).toBe(503);
    expect(result.headers.get('Cache-Control')).toBe('no-store');
  });
  it.each([{}, { ...index, version: 2 }, { ...index, digest: '../' }, { ...index, sizes: [1, -1] },
    { ...index, sizes: [1, 25 * 1024 * 1024] }, { ...index, sizes: [1, 2, 3, 4, 5, 6] }])('rejects an invalid index %j', async bad => {
    const load = vi.fn(async () => Response.json(bad));
    expect((await catalogAsset(request(), site, fetcher(load))).status).toBe(503);
    expect(load).toHaveBeenCalledOnce();
  });
  it('preserves ordinary asset behavior outside snapshot paths and when an index is absent', async () => {
    const load = vi.fn(async (r: Request) => r.url.endsWith('index.json') ?
      new Response(null, { status: 404 }) : new Response('static'));
    for (const path of ['data/other.json', 'data/parts/catalog.json.0.bin', 'data/2025.json/', 'inspector/']) {
      load.mockClear();
      const incoming = new Request(new URL(path, site));
      expect(await (await catalogAsset(incoming, site, fetcher(load))).text()).toBe('static');
      expect(load).toHaveBeenCalledExactlyOnceWith(incoming);
    }
    for (const name of ['catalog', 'series', 'review', 'meta', 'health', '2025']) {
      load.mockClear();
      const incoming = new Request(new URL('data/' + name + '.json', site));
      expect(await (await catalogAsset(incoming, site, fetcher(load))).text()).toBe('static');
      expect(load).toHaveBeenCalledTimes(2);
      expect(load).toHaveBeenLastCalledWith(incoming);
    }
  });
});
