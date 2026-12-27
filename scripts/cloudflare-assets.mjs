import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, readdirSync, statSync, unlinkSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { isPublicCatalogPath } from './catalog-deploy.mjs';

// Cloudflare accepts individual assets up to 25 MiB. Only the deployment copy
// changes. Keep the Git snapshot, Pages build and local preview byte-addressable.
export const partBytes = 24 * 1024 * 1024;

/** @param {string} root */
export function prepareCloudflareAssets(root) {
  const data = join(root, 'build', 'data');
  const parts = join(data, 'parts');
  const packed = [];
  for (const entry of readdirSync(data, { withFileTypes: true })) {
    const name = entry.name;
    if (!isPublicCatalogPath('static/data/' + name)) continue;
    if (!entry.isFile()) throw new Error('Expected a regular snapshot file.');
    const file = join(data, name);
    const length = statSync(file).size;
    if (length <= partBytes) continue;
    if (length > 5 * partBytes) throw new Error('Snapshot exceeds the supported publication size.');
    const original = readFileSync(file);
    if (!original.equals(readFileSync(join(root, 'static', 'data', name)))) {
      throw new Error('Build output differs from the committed snapshot.');
    }
    const digest = createHash('sha256').update(original).digest('hex');
    mkdirSync(parts, { recursive: true });
    const sizes = [];
    const check = createHash('sha256');
    for (let offset = 0; offset < length; offset += partBytes) {
      const chunk = original.subarray(offset, offset + partBytes);
      const path = join(parts, `${name}.${digest}.${sizes.length}.bin`);
      writeFileSync(path, chunk, { flag: 'wx' });
      check.update(readFileSync(path));
      sizes.push(chunk.length);
    }
    if (check.digest('hex') !== digest) throw new Error('Snapshot part verification failed.');
    writeFileSync(join(parts, name + '.index.json'), JSON.stringify({ version: 1, digest, sizes }), { flag: 'wx' });
    unlinkSync(file);
    packed.push({ name, length, parts: sizes.length });
  }
  return packed;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  for (const { name, length, parts } of prepareCloudflareAssets(process.cwd())) {
    console.log(`Prepared ${name} (${length} bytes) as ${parts} Cloudflare assets.`);
  }
}
