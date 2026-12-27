// Static assets are normally served before this Worker runs. A large snapshot
// lives in separately uploaded parts within this same immutable deployment.
type Index = { version: 1; digest: string; sizes: number[] };
function valid(index: Index) {
  return index?.version === 1 && typeof index.digest === 'string' && /^[a-f0-9]{64}$/.test(index.digest)
    && Array.isArray(index.sizes) && index.sizes.length >= 2 && index.sizes.length <= 5
    && index.sizes.every(size => Number.isSafeInteger(size) && size > 0 && size <= 24 * 1024 * 1024);
}
const unavailable = () => new Response('Snapshot unavailable.', { status: 503, headers: { 'Cache-Control': 'no-store' } });

async function transfer(responses: Response[], target: WritableStream<Uint8Array>) {
  try {
    for (const response of responses) await response.body!.pipeTo(target, { preventClose: true });
    await target.close();
  } catch (error) {
    await target.abort(error).catch(() => {});
    await Promise.allSettled(responses.map(item => item.body?.cancel()));
  }
}

export async function catalogAsset(request: Request, site: URL, assets: Fetcher): Promise<Response> {
  const route = new URL(request.url).pathname.slice(site.pathname.length);
  const match = /^data\/((?:catalog|series|review|meta|health|\d{4})\.json)$/.exec(route);
  if (!match || !['GET', 'HEAD'].includes(request.method)) return assets.fetch(request);

  // Never forward cookies, query parameters or range headers to part requests.
  const base = new URL('data/parts/' + match[1], site).href;
  const load = (suffix: string, method = 'GET') =>
    assets.fetch(new Request(base + suffix, { method, headers: { 'Accept-Encoding': 'identity' } }));
  try {
    const indexFile = await load('.index.json');
    if (indexFile.status === 404) {
      await indexFile.body?.cancel();
      return assets.fetch(request);
    }
    if (indexFile.status !== 200 || Number(indexFile.headers.get('Content-Length')) > 1024) return unavailable();
    const index = await indexFile.json<Index>();
    if (!valid(index)) return unavailable();
    const { digest, sizes } = index;
    const etag = `"${digest}"`;
    const headers = { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'public, max-age=0, must-revalidate', ETag: etag };
    if (request.headers.get('If-None-Match') === etag) return new Response(null, { status: 304, headers });
    // Open every part before returning 200. Bytes then flow in order with
    // backpressure, even if a boundary cuts through a multi-byte character.
    const parts = await Promise.all(sizes.map((_, i) =>
      load(`.${digest}.${i}.bin`, request.method).catch(() => unavailable())
    ));
    if (parts.some((part, i) => part.status !== 200 || (!part.body && request.method === 'GET')
      || (part.headers.has('Content-Length') && Number(part.headers.get('Content-Length')) !== sizes[i]))) {
      await Promise.allSettled(parts.map(part => part.body?.cancel()));
      return unavailable();
    }
    const total = sizes.reduce((a, b) => a + b, 0);
    if (request.method === 'HEAD') return new Response(null, { headers: { ...headers, 'Content-Length': String(total) } });
    const stream = new FixedLengthStream(total);
    void transfer(parts, stream.writable);
    return new Response(stream.readable, { headers });
  } catch {
    return unavailable();
  }
}
