# 🪎 Shelf Goblin

An audiobook catalog for LitRPG and progression fantasy. Follow series, track the
books you have read, find similar series, and check audio releases. Forked from
[LitRPG Chart](https://github.com/iamnbutler/litrpg-chart).

[Open Shelf Goblin](https://shelfgobl.in/) · [Catalog inspector](https://shelfgobl.in/inspector/)

## Run the app

Use Node 22.9+ and npm. A fresh checkout runs from committed public JSON without a
catalog database, API keys, or the private producer repository.

```sh
npm ci
npm run dev
npm run check
npm run check:worker
npm test
npm run build
```

`npm ci` builds the shared catalog contract before synchronizing SvelteKit. After
changing contract source, run `npm run build:contract` before checking consumers.

The app opens into a compact cover grid with search, filters, series details, and
release views. My library contains followed series; read state belongs to books,
with edition aliases preserving older saved IDs. Future releases and unresolved
audio dates are not silently marked read. GitHub sign-in synchronizes a library
across devices; browsing and a guest library also work without an account.

### Browsing and search

The default grid and Similar select the opening recording before ranking.
Curated or reviewed openings and assessed listings with matching cover
evidence can qualify. For other listings the app requires a recorded release,
a complete listing, a matched fiction category and either a completed check
of the exact artwork and listing or an explicit genre declaration backed by
a publisher represented in reviewed series. A conflicting assessment,
outstanding marketing check or content warning blocks that additional path.
An unassessed cover remains unknown. Popularity only orders eligible results.

Search includes the wider catalog. **Filters → Include unscreened series**
also opens it for browsing during this visit. Both paths still respect
content preferences, including age restrictions, and require a valid
starting volume. Library membership and progress use the complete series.

## App and catalog ownership

| Repository | Owns |
| --- | --- |
| [shelfgoblin](https://github.com/iamnbutler/shelfgoblin) — public | UI, reader accounts and libraries, account Worker, public JSON, shared catalog contract |
| [shelfgoblin-data](https://github.com/iamnbutler/shelfgoblin-data) — private | Acquisition, SQLite and migrations, source evidence, OpenAI/Jev enrichment, quality research, benchmarks, exports, backups |

The reader and the inspector’s All listings view read `static/data/catalog.json`.
The Core series view reads `static/data/health.json`. Both views share the catalog inspector
at `/inspector/`. The `/listings/` shortcut opens All listings and accepts a
`?q=` search. Both files are replaceable public snapshots.
Builds and page loads never scrape sources or call models. The inspector
scores data completeness and the evidence behind each record. Experimental
book, series, and author rankings remain in the producer until calibrated and
explicitly enabled for readers.

Full source pages, review bodies, reviewer identifiers, model receipts, private
reports, and cached assets stay in the private producer and its archive. Public
exports carry bibliographic facts, cover links, classifications and derived
reader context. Descriptions distinguish cleaned legacy store copy from
summaries based on publisher material. A review date marks an editorial review. Keep acquisition and model
credentials out of browser code and committed files. Pipeline commands and
restore instructions now live in the
[producer documentation](https://github.com/iamnbutler/shelfgoblin-data).

## Shared catalog contract

[packages/catalog-contract](packages/catalog-contract/README.md) is the single
implementation of public catalog types and pure identity, edition, series,
audio-coverage, and recommendation behavior. The app uses it as a workspace;
`src/lib` retains compatibility re-exports. The producer installs a versioned
public GitHub release archive with an exact URL and lockfile integrity.

```sh
npm run build:contract
npm test
npm pack --workspace @shelfgoblin/catalog-contract
```

To release a contract change, bump its version, build and test it, attach the
package archive to a new immutable
[public release](https://github.com/iamnbutler/shelfgoblin/releases), then update the
producer's dependency and lockfile together. Never replace a released archive or
copy the source into the producer. App builds use the local workspace and do not
fetch a contract release.

## Recurring catalog work

The public repository's `catalog-refresh.yml` runs private producer code on
standard public-repository runners, avoiding private-repository Actions minutes.
It schedules a bounded refresh at **08:17 UTC daily**. Both the workflow and worker
skip **22:00–02:00 UTC**, including delayed and manual starts, and reserve time for
a private checkpoint before 22:00.

An explicitly requested one-off manual refresh can opt into `allow_outside_window`.
It defaults to false, applies only to that refresh and its deployment, and is
ignored for scheduled runs. The work, checkpoint, and deployment time limits
remain in force.

The private GitHub App **Shelf Goblin Catalog CI** is installed only on
`iamnbutler/shelfgoblin-data` with Contents read/write and required metadata
access. It has no webhook or user authorization flow. Each job mints its own
one-hour token for that repository, read-only for verification or recovery and read/write
for checkpoints. The token is revoked at job exit. Only the pinned token action
receives `CATALOG_APP_PRIVATE_KEY`, an Actions secret. `CATALOG_APP_CLIENT_ID`
is a repository variable. To rotate the key, add a second key in the app settings,
replace the encrypted secret, run verification, then revoke the old key.
The workflow's `GITHUB_TOKEN` writes only to this public repository.
Paid refreshes use the configured encrypted `OPENAI_API_KEY` and
`TYPESAFE_API_KEY` secrets. The verification-only job reserves its 15-minute
timeout; full refreshes reserve 27 minutes for work and checkpointing.

Manual dispatch defaults to `task=verify`, which installs, type-checks, and tests
the private producer without model credentials. Use `task=refresh` for catalog
work; its manual default `no_enrich=true` skips paid inference. The scheduled
refresh enables the configured bounded enrichment stages.

After an export failure with a verified private checkpoint, fix the export and
run `task=republish`. It reads the latest verified checkpoint and regenerates
the public files without source requests, inference or a new private release.
It checks the restored files and latest release again before publication.
The normal UTC window and public deployment checks apply. A new generation
timestamp leaves each source observation and recording date unchanged.

A refresh restores and verifies the private snapshot, processes selected work,
and saves a private checkpoint before committing allowed public JSON. Private
child logs stay on the ephemeral runner; raw evidence and test output are never
uploaded as public artifacts. Checkpoint failure prevents public publication.
Runner loss can still interrupt a checkpoint, so inspect a failed run before
retrying paid work. Publication also requires consistent generation timestamps,
catalog totals, recording and library keys, and matching year, series, review
and health projections.

The producer restores each newly packed archive before upload. A failed save
reports a fixed checkpoint step and whether processing or export also failed.
Keep the prior release and any draft intact. The next paid run checks for
unresolved attempts that could have incurred charges. If it finds one or
cannot confirm review status, the run warns that paid enrichment is held.
Free source work, checkpointing and publication can still proceed under the
usual checks. Review each affected attempt in the private producer before
resuming payments. Mark a checkpoint reconciled only with proof that no
purchase can repeat or after restoring and verifying the missing receipts
in the checkpoint the next run will use. A lost upload can leave an older
backup with no record of a charge. Keep the hold if uncertain.
To test a new save without paying for inference, dispatch
`task=refresh` with `no_enrich=true` during the normal run window.

A verified checkpoint can also contain individual provider requests whose
outcome is unknown. The summary reports their count, capped at `100+`.
Automatic retries for those requests stay blocked across refreshes while
unrelated work can proceed. Reconcile each one in the private producer.
This is independent of the hold for an unconfirmed checkpoint.

After two new uncertain outcomes for one provider in a scheduled run,
the summary names that provider and new calls to it pause for the rest
of the run. This includes a successful HTTP status followed by a lost
response body. Other providers can continue. The next healthy run can pick
up unsent work automatically, including a cover with a saved vision result.
The pause resets each run. Individual requests awaiting review stay blocked.
Explicit rate limits keep their existing retry and backoff rules.

A new provider pause marks the run degraded, even when the two failures
occur in different stages. If the catalog changed, the workflow deploys
the validated commit and checks the live snapshot before failing the run
to flag the pause. With unchanged output, the workflow flags the failure
after checking the publication result and skips deployment. Historical
holds, one uncertain purchase and intentionally free runs do not trigger
this alert.

A scheduled run may check up to three registered first books for text editions.
The summary counts completed lookups, including searches without a match.
A lookup cannot confirm a recording or change a reader's progress. Automatic
collection and analysis of individual comments are disabled. Existing reviewed
summaries remain available.

After primary work, a scheduled run may recheck overdue recordings already
in the catalog. These optional checks require a healthy source and spare time.
They start at eight checks a day and stop at 150, within the existing work
deadline. They do not increase any paid budget. Only an accepted recording
check advances its freshness. Manual refresh and recovery skip this stage.

The run summary reports bounded stage counts and fixed stop reasons.
The table says `All attempts held for review` whenever every attempt in a
stage needs review. That status alone triggers an alert at five or more
attempts, independently of a provider pause. A blocked source preserves
the last accepted data. When a provider cannot authenticate,
the worker stops paid processing and can still checkpoint and publish validated
changes. The final stage check fails the run after deployment in this case.
Check the stage summary and live verification before retrying. A stage alert
alone does not call for another deployment.

After a successful refresh creates a public catalog commit, the same workflow
automatically deploys it to **https://shelfgobl.in/**. It verifies the worker's
completion receipt, the private-checkpoint flag, the public-only commit diff,
and the pushed commit. A separate runner checks out that exact commit and runs
the app checks, Worker typecheck, tests, and build without private data or
deployment credentials. Only the final deployment step receives the encrypted
`CLOUDFLARE_API_TOKEN` secret; the account and canonical Worker remain configured
in `wrangler.jsonc`. The run summary records the verified commit and whether
Cloudflare accepted its deployment.

`CLOUDFLARE_API_TOKEN` is provisioned as an encrypted Actions repository secret.
It has Workers Scripts:Edit for the configured Cloudflare account and Workers
Routes:Edit only for `shelfgobl.in`. It has no D1 or DNS-edit permission. The final step checks
Cloudflare's token status and warns 45 days before expiry.
Renew by **December 26, 2027** and replace the encrypted Actions secret.
A developer's local Wrangler sign-in does not configure this CI credential.

After Cloudflare accepts the deployment, a credential-free step checks the
checkout against the verified commit. One attempt must receive HTTP 200 and
match the exact bytes of `meta.json`, `catalog.json` and `health.json`.
Each retry starts over with a fresh query string. Redirects are rejected.
Up to nine attempts share 100 seconds, including waits and response bodies.
Each request gets at most 15 seconds. This leaves 20 seconds of the two-minute
step for startup and reporting.

Each failed attempt records the file, attempt number, HTTP status class,
reason and elapsed time. A transport failure can occur before any status is
available. A failed check leaves the deployment unconfirmed. Check the
deployed version and run the following read-only check from a clean checkout
of the exact published commit. It needs no credentials and starts no refresh
or deployment.

```sh
CATALOG_DEPLOY_SHA="$(git rev-parse HEAD)" node scripts/catalog-live.mjs snapshot
```

Deployment reserves a fresh 15-minute window after runner delays and rechecks a
five-minute reserve immediately before deploying. A late job is deferred; if
`main` advanced after publication, deployment stops instead of rolling the app
back. In either case the public catalog commit remains saved, but the live app
is unchanged by that run. A failed check or deploy also leaves the checkpoint
and commit intact. Verification-only and unchanged-catalog runs do not deploy.
After a deferred job or a corrected deployment failure, rerun only the **deploy**
job; the producer does not need to run or buy enrichment again. The retry still
requires the recorded catalog commit to be current `main` and a permitted UTC
window. A deferred job or failed pre-deployment check leaves the live site
untouched; if Wrangler itself fails, check Cloudflare's deployment status before
assuming whether the request reached it.
The legacy GitHub Pages workflow remains manual. Account D1 migrations must
still be reviewed and applied separately before deploying code that needs them.

## Large public snapshots

`npm run build:cloudflare` builds the canonical site and checks the published JSON
against [Cloudflare's per-asset limit](https://developers.cloudflare.com/workers/platform/limits/).
Files up to 24 MiB use ordinary static delivery. For a larger file, the build
verifies it against `static/data`, writes parts up to 24 MiB each and checks
their combined digest before removing the oversized deployment copy. A maximum
of five parts keeps every request within one set of concurrent fetches.

The [Worker](workers/catalog-assets.ts) serves the same JSON URL from the
[same deployment's assets](https://developers.cloudflare.com/workers/static-assets/routing/worker-script/).
A missing part fails the request before streaming. The catalog snapshot in Git,
local `npm run build` and historical Pages builds keep the original single files.
The producer's public file list and reader data contract are unchanged.

## Accounts and deployment

Cloudflare serves `https://shelfgobl.in/`. The account Worker exchanges GitHub
OAuth codes server-side using state and PKCE; D1 stores account libraries and
hashed session tokens. Library revisions prevent stale writes from silently
replacing newer changes. Guests can explicitly add their local library to an
account, or use export/import. The optional adult-content setting uses a
self-attested date of birth; GitHub sign-in does not verify age.

Production resources retain their compatibility names: Worker `litrpg-hub`, D1
binding `DB`, and database `litrpg-hub-accounts`. Browser storage keys and older
library export formats also remain unchanged. [wrangler.jsonc](wrangler.jsonc)
records the production origin and existing database ID.

```sh
npm run db:migrate          # Apply reviewed account migrations before deployment
npm run secrets:cloudflare # Upload only the two OAuth credentials from .env
npm run deploy:cloudflare  # Build at / and deploy the app + account Worker
```

Register `https://shelfgobl.in/auth/callback/` in the GitHub OAuth app and keep
`SITE_URL` / `OAUTH_GITHUB_REDIRECT_URI` aligned. Catalog refreshes deploy through
the guarded workflow above; the command remains available for direct app
deployments. The Pages workflow is manual; a repository rename changes its project path. The
`BASE_PATH=/litrpg-hub` CI build tests the historical subpath only and does not
promise that the old Pages URL remains hosted.

The unchanged Worker ID preserves the
[former Workers address](https://litrpg-hub.iamnbutler.workers.dev/) for compatibility.
Browser storage is origin-specific: unsynced old-domain libraries need exporting
there and importing at Shelf Goblin. Synced account libraries remain attached to
the same GitHub identity. Signing in does not automatically combine guest data
with account data.

For local accounts, use a separate development OAuth app with callback
`http://localhost:5173/auth/callback/`. Put its two credentials in ignored
`.dev.vars.local`, run `npm run db:migrate:local`, then start `npm run dev:accounts`
and `npm run dev` in separate terminals. Vite proxies account requests to Wrangler;
local D1 state stays under `.wrangler/`. Browsing needs neither service nor keys.
