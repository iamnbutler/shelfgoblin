# Shelf Goblin catalog contract

This public package owns the serializable catalog, reader-context, and inspector
types, plus pure identity, edition, audio-coverage, series, and recommendation
behavior. It has no network, database, browser-storage, account, or private-evidence
dependencies.

The reader app uses this workspace directly. Its `src/lib` modules re-export the
package so existing application imports remain compatible. The private data
producer installs a released, versioned package archive with lockfile integrity;
it never imports a sibling application checkout.

## Listing formats

Version 1.4 adds `listingEdition`, `isCalendarEdition` and `listingVolume`.
A feed remains a podcast even when its title omits that word. The release
calendar includes collections and dramatized recordings. A collection or
a feed has no single book number. Preserve the listing ID for lookup and
the original order in the underlying source.

Version 1.5 recognizes explicit publisher packs, consecutive comma-separated
volume lists and a matching range for a named trilogy or duology. A series
name alone cannot prove a set. `groupSeries` accepts an optional fourth
argument mapping a collection listing to its historical reading key. Only
retained collections participate. Their `CatalogWork.collection` flag keeps
the saved item outside mainline counts, even in a group with no individual
volumes. `individualWorks` excludes collections from series rankings and
last or next releases. The calendar can still show the set itself.
Unrelated editions cannot inherit a collection's key or rating.
An inspector series with saved sets includes `collectionListings` so its
reader link still works even without individually listed books. The count
does not confer a recording, link or release date on any individual book.

## Release evidence

Version 1.1 adds optional per-recording proof to audio coverage. A producer
providing `recordingScope` must supply all identity-checked full recordings
for the selected market, including those with missing dates. An empty proof set
means no confirmed recordings. A snapshot that predates this field keeps its
previous fallback behavior. `workRelease` drives reading progress, and
`editionRelease` resolves a particular performance. Only a complete, current
bibliography supports a claim that a reader is up to date.

`recordingIds` enumerates visible performances. `editionIds` also includes
lookup aliases that keep old saves working. Keep these uses separate.

Version 1.2 adds optional `listingEvidence` on works outside reviewed coverage.
An individual listing can show a release only after an observation on or after
the listed day. A preorder expires after seven days or when its release day
arrives, whichever happens first. An empty observation list means unconfirmed.
Listing evidence leaves `verified` false. A reviewed series uses its own
recording proof and corrections. A saved read survives an unconfirmed date.

Use `workRelease` for progress and `editionRelease` for a particular performance.
Source dates in the catalog are listing claims. They may differ from the
dates eligible for the public release calendar.

## Inspector audio

`audio.listed` means the same series and work have a recording row in the
corresponding public reader snapshot. A publisher can identify a retained
audiobook before the reader has a listing. That work is unverified and has no
audio release date. Older snapshots with no `listed` flag had a listing for
every retained audio work. Neither presence nor a link establishes a release.

## Discovery

The `discovery` entry point selects the canonical opening work and eligible
edition before ranking. Catalog mode allows broader browsing and direct search.
Feed mode includes verified, reviewed openings and assessed listings with a
matching cover observation, a clear genre match and a coherent description
assessment. An exact recording without an assessment can also qualify when
`listingSupport` confirms a relevant fiction category, consistent release,
cast and format. This requires a completed check of the exact cover and
listing, or `catalog` support plus an explicit genre declaration and no
contrary artwork evidence. A matching release observation on or after the
release day is mandatory. The producer recalculates support per export.
Neither a publisher credit, a genre label nor popularity qualifies a book
on its own. The field leaves content, evidence and reading history intact.

Recommendations default to feed mode. Both respect content preferences. Use the selected book for display
and the original series for the library and reading progress.

`marketingChecked` distinguishes an assessment of the artwork alone from a
completed check of the artwork and its listing together. A false value keeps an
unreviewed opening outside promotion. True indicates completion only. Older
exports omit the property. Checks apply to one edition and its exact image.

`retailerAudience` reports an explicit adult product marker or Erotica category
for this edition. Missing or negative store flags carry no assurance. Neither
observation establishes harem structure, explicit scenes or cover content.
These listings stay outside discovery unless both adult filters are off.

## Build and release

From the application checkout:

```sh
npm run build --workspace @shelfgoblin/catalog-contract
npm pack --workspace @shelfgoblin/catalog-contract
```

Packing includes compiled ESM JavaScript and declarations under `dist/`. Source
maps refer to package source filenames and contain no private data. Publish the
archive as an immutable public GitHub release asset, then update the producer's
exact archive URL and lockfile together. Do not replace an existing release asset
in place. Bump the package version whenever a published contract or behavior
changes; breaking consumers requires a major version.

The exported subpaths are `catalog`, `series`, `edition`, `audio-coverage`,
`reader-context`, `catalog-health`, `discovery`, and `recommend`. Existing app tests exercise
these through the compatibility re-exports, and producer tests exercise the same
compiled implementation through the installed package.

The package deliberately preserves the existing `catalog` / `recommend` module
cycle. Recommendation code reads catalog constants inside function calls, not
during module initialization.
