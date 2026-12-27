import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, truncateSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { partBytes, prepareCloudflareAssets } from './cloudflare-assets.mjs';

let dir: string, built: string, source: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'public-catalog-'));
  source = join(dir, 'static', 'data');
  built = join(dir, 'build', 'data');
  for (const folder of [built, source]) mkdirSync(folder, { recursive: true });
});
afterEach(() => rmSync(dir, { force: true, recursive: true }));

describe('Cloudflare catalog packaging', () => {
  it('leaves ordinary assets untouched and does not create an index for them', () => {
    const all = ['health.json', 'catalog.json', 'series.json', 'review.json', 'meta.json', '2026.json'];
    for (const name of all) writeFileSync(join(built, name), '[]');
    expect(prepareCloudflareAssets(dir)).toEqual([]);
    expect(readdirSync(built).sort()).toEqual(all.sort());
  });

  it('reassembles an oversized snapshot exactly, including a UTF-8 character spanning two parts', () => {
    const bytes = Buffer.concat([Buffer.from('["'), Buffer.alloc(partBytes - 3, 97), Buffer.from('🐉"]')]);
    for (const folder of [built, source]) writeFileSync(join(folder, 'health.json'), bytes);
    expect(prepareCloudflareAssets(dir)).toEqual([{ name: 'health.json', length: bytes.length, parts: 2 }]);
    const parts = join(built, 'parts');
    const index = JSON.parse(readFileSync(join(parts, 'health.json.index.json'), 'utf8'));
    expect(index).toEqual({
      version: 1, sizes: [partBytes, 5], digest: createHash('sha256').update(bytes).digest('hex')
    });
    expect(existsSync(join(built, 'health.json'))).toBe(false);
    const check = createHash('sha256');
    for (let i = 0; i < index.sizes.length; i++) {
      const file = join(parts, `health.json.${index.digest}.${i}.bin`);
      expect(statSync(file).size).toBeLessThan(25 * 1024 * 1024);
      check.update(readFileSync(file));
    }
    expect(check.digest('hex')).toBe(index.digest);
    expect(createHash('sha256').update(readFileSync(join(source, 'health.json'))).digest('hex')).toBe(index.digest);
    expect(prepareCloudflareAssets(dir)).toEqual([]);
  });

  it('refuses a changed file and never packs a path outside the public catalog', () => {
    for (const name of ['catalog.json', 'unrelated.json']) {
      writeFileSync(join(built, name), '[]');
      truncateSync(join(built, name), partBytes + 1);
    }
    writeFileSync(join(source, 'catalog.json'), '[]');
    expect(() => prepareCloudflareAssets(dir)).toThrow('differs');
    expect(readdirSync(built).sort()).toEqual(['catalog.json', 'unrelated.json']);
    rmSync(join(built, 'catalog.json'));
    expect(prepareCloudflareAssets(dir)).toEqual([]);
  });
});
