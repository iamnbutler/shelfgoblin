import { describe, expect, it, vi } from 'vitest';
import { render } from 'svelte/server';
import type { Catalog, CatalogBook } from '../catalog';
import { fetchListings, listingRows, visibleListings } from './listings';
import ListingTable from './ListingTable.svelte';

vi.mock('$app/paths', () => ({ resolve: (path: string) => `/base${path}` }));

const generatedAt = '2026-12-20T15:00:00Z';
function book(id: string, over: Partial<CatalogBook> = {}): CatalogBook {
	return {
		id, title: 'First book', series: 'Example', seriesKey: 'example', seriesNumber: 1, author: 'A. Author',
		narrator: 'Renée Reader', edition: 'audiobook', scope: 'indexed', releaseDate: '2026-11-01',
		subgenres: ['litrpg'], sources: [{ name: 'Audible', fetchedAt: '2026-10-15T00:00:00Z' }],
		issues: [], ...over
	} as CatalogBook;
}
const work = {
	id: 'work-example-1', number: 1, title: 'First book', bookId: 'original',
	editionIds: ['original', 'alternate', 'old-id'], recordingIds: ['original', 'alternate'],
	audioReleaseDate: '2026-11-01', verified: false,
	listingEvidence: [
		{ editionId: 'original', releaseDate: '2026-11-01', observedAt: '2026-11-02T12:00:00Z' },
		{ editionId: 'alternate', releaseDate: '2026-12-15', observedAt: '2026-12-13T01:00:00Z' }
	]
};
const catalog: Catalog = {
	version: 1, generatedAt, sourceSnapshotAt: null,
	stats: { books: 4, series: 1, assessed: 0, needsReview: 0, staleSources: 4 },
	series: [{ id: 'example', title: 'Example', author: 'A. Author', curated: true, works: [work],
		aliases: [], description: '', genres: [], coverBookId: 'original', status: 'ongoing', sourceUrls: [], updatedAt: null }],
	books: [book('original'), book('alternate', { releaseDate: '2026-12-15', narrator: null }), book('old-id'),
		book('set', { edition: 'collection', title: 'Box set' })]
};

describe('all listings', () => {
	const rows = listingRows(catalog);
	it('separates the two recordings, an old key and a collection', () => {
		expect(rows.map(row => row.label)).toEqual(['Released', 'Unconfirmed', 'Lookup key', 'Collection']);
		expect(visibleListings(rows, 'core', 'overdue', '', 'new').map(row => row.book.id)).toEqual(['alternate']);
		expect(visibleListings(rows, 'litrpg', 'cast', '', 'new').map(row => row.book.id)).toEqual(['alternate']);
		expect(visibleListings(rows, 'aliases', 'all', '', 'old').map(row => row.book.id)).toEqual(['old-id']);
		expect(visibleListings(rows, 'other', 'all', '', 'title').map(row => row.book.id)).toEqual(['set']);
	});
	it('keeps feeds and collections in listings without inventing a single book label', () => {
		const items = listingRows({ ...catalog, books: [
			book('bundle', { title: 'The Garden, Books 1-3', edition: 'collection' }),
			book('radio', { title: 'Evening News', edition: 'podcast' })
		] });
		expect(items.map(row => row.label)).toEqual(['Collection', 'Podcast']);
		expect(items.map(row => row.volume)).toEqual([null, null]);
		const html = render(ListingTable, { props: { rows: items } }).body;
		expect(html).toContain('The Garden, Books 1-3');
		expect(html).not.toContain(' · Book 1');
	});
	it('searches narrator, title and exact work or listing ID', () => {
		expect(visibleListings(rows, 'all', 'released', 'renee first', 'title')).toHaveLength(1);
		expect(visibleListings(rows, 'all', 'all', 'work-example-1', 'series')).toHaveLength(3);
		expect(visibleListings(rows, 'all', 'all', 'original', 'title')).toHaveLength(1);
	});
	it('uses recording-specific dates and requires fresh preorder evidence', () => {
		const scheduled = listingRows({ ...catalog, generatedAt: '2026-12-14T00:00:00Z' })[1];
		expect(scheduled.audio).toMatchObject({ state: 'scheduled', date: '2026-12-15', overdue: false });
		expect(rows[1].audio).toMatchObject({ state: 'unknown', overdue: true });
		expect(rows[0].date).toBe('2026-11-01');
	});
	it('gives each recording a named native button and a corresponding detail row', () => {
		const html = render(ListingTable, { props: { rows } }).body;
		for (const row of rows) {
			expect(html).toContain(`aria-controls="listing-${row.book.id}"`);
			expect(html).toContain(`id="listing-${row.book.id}"`);
			expect(html).toContain(`<code>${row.book.id}</code>`);
		}
		expect(html).toContain('First book');
		expect(html).toContain('Unconfirmed');
	});
	it('reads only the public catalog and rejects duplicate listing IDs', async () => {
		const signal = new AbortController().signal;
		const fetcher = vi.fn().mockResolvedValueOnce(Response.json(catalog))
			.mockResolvedValueOnce(Response.json({ ...catalog, books: [book('x'), book('x')] }));
		expect((await fetchListings('/data/catalog.json', signal, fetcher)).rows).toHaveLength(4);
		expect(fetcher).toHaveBeenCalledWith('/data/catalog.json', { method: 'GET', credentials: 'omit', cache: 'no-store', signal });
		await expect(fetchListings('/data/catalog.json', signal, fetcher)).rejects.toThrow('Could not read the catalog');
	});
});
