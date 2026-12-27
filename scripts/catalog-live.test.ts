import { describe, it, expect, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { checkDeploymentToken, liveSnapshotMatches } from './catalog-live.mjs';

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
