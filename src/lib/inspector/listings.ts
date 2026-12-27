import { listingEdition, listingVolume } from '../edition';
import { searchText } from './search';
import type { Catalog, CatalogBook } from '../catalog';
import { editionRelease, workIndex, workRelease, type CatalogSeries, type CatalogWork } from '../series';
import { compareTitles } from '../title-sort';

export const scopes = {
	all: 'All listings', litrpg: 'LitRPG', core: 'Core series', indexed: 'Indexed',
	review: 'Genre review', aliases: 'Lookup keys', other: 'Other productions'
};
export const evidence = {
	all: 'Any status', unknown: 'Unconfirmed audio', overdue: 'Past preorder date',
	scheduled: 'Scheduled audio', released: 'Released audio', cast: 'Missing narrator',
	runtime: 'Missing runtime', cover: 'Missing cover', summary: 'Missing description',
	old: 'Check over 30 days old', unseen: 'No source check'
};
export const orders = {
	series: 'Series and volume', new: 'Newest date', old: 'Oldest check',
	checked: 'Latest check', title: 'Title A–Z'
};
const formatLabels = { collection: 'Collection', podcast: 'Podcast', dramatized: 'Dramatized audio', audiobook: 'Other audio' };
const releaseLabels = { released: 'Released', scheduled: 'Scheduled', unknown: 'Unconfirmed' };
const day = 86_400_000;

function recording(book: CatalogBook, series: CatalogSeries, work: CatalogWork, asOf: string) {
	const { state, date: confirmedDate } = editionRelease(series, work, book, asOf);
	const proof = series.audioCoverage?.recordings?.find(item => item.workId === work.id && item.editionId === book.id)
		?? work.listingEvidence?.find(item => item.editionId === book.id);
	const date = confirmedDate ?? book.releaseDate;
	const overdue = state === 'unknown' && !!date && date <= asOf.slice(0, 10) &&
		proof?.releaseDate === date && proof.observedAt.slice(0, 10) < date;
	return {
		state, label: releaseLabels[state], date, overdue, observed: proof?.observedAt,
		workState: releaseLabels[workRelease(series, work, asOf).state]
	};
}

export function listingRows(catalog: Catalog) {
	const index = workIndex(catalog.series ?? [], catalog.books);
	return catalog.books.map(book => {
		const parent = index.get(book.id);
		const work = parent?.work;
		const series = parent?.series;
		const alias = !!work?.recordingIds && !work.recordingIds.includes(book.id);
		const format = listingEdition(book);
		const volume = listingVolume(book);
		const other = format !== 'audiobook' || !work;
		const audio = !alias && !other && series ? recording(book, series, work, catalog.generatedAt) : null;
		const audible = book.sources.filter(source => source.name.toLowerCase() === 'audible');
		const checked = (audible.length ? audible : book.sources).map(source => source.fetchedAt).sort().at(-1);
		const tags = {
			all: true, core: !!series?.curated, litrpg: book.subgenres.includes('litrpg'), aliases: alias, other,
			indexed: book.scope === 'indexed', review: book.scope === 'review',
			unknown: audio?.state === 'unknown', overdue: !!audio?.overdue,
			scheduled: audio?.state === 'scheduled', released: audio?.state === 'released',
			cast: !!audio && !book.narrator, runtime: !!audio && !book.runtimeMinutes, cover: !book.coverUrl,
			summary: !book.description, old: !!checked && Date.parse(catalog.generatedAt) - Date.parse(checked) > 30 * day, unseen: !checked
		};
		const text = searchText([book.title, book.subtitle, book.author, book.narrator, book.series, volume,
			book.id, work?.id, series?.id, series?.title, ...book.subgenres].join(' '));
		return {
			book, series, work, checked, audio, tags, text, volume,
			label: alias ? 'Lookup key' : audio?.label ?? formatLabels[format],
			date: alias ? null : audio?.date ?? book.releaseDate
		};
	});
}
export type ListingRow = ReturnType<typeof listingRows>[number];

const collator = new Intl.Collator('en', { numeric: true, sensitivity: 'base' });
function bySeries(a: ListingRow, b: ListingRow) {
	return collator.compare(a.book.series || a.book.title, b.book.series || b.book.title) ||
		collator.compare(a.book.author, b.book.author) || (a.volume ?? Infinity) - (b.volume ?? Infinity) ||
		compareTitles(a.book.title, b.book.title) || a.book.id.localeCompare(b.book.id);
}

export function visibleListings(rows: ListingRow[], scope: keyof typeof scopes, gap: keyof typeof evidence, query: string, order: keyof typeof orders) {
	const terms = searchText(query).split(' ');
	const exact = rows.some(row => row.book.id === query || row.work?.id === query || row.series?.id === query);
	return rows.filter(row => row.tags[scope] && row.tags[gap] &&
		(exact ? row.book.id === query || row.work?.id === query || row.series?.id === query : terms.every(term => row.text.includes(term)))
	).sort((a, b) => {
		const delta = order === 'new' ? (b.date ?? '').localeCompare(a.date ?? '') :
			order === 'old' ? (a.checked ?? '').localeCompare(b.checked ?? '') :
			order === 'checked' ? (b.checked ?? '').localeCompare(a.checked ?? '') :
			order === 'title' ? compareTitles(a.book.title, b.book.title) : 0;
		return delta || bySeries(a, b);
	});
}

export async function fetchListings(url: string, signal: AbortSignal, fetcher: typeof fetch = fetch) {
	const response = await fetcher(url, { method: 'GET', cache: 'no-store', credentials: 'omit', signal });
	if (!response.ok) throw new Error(`Could not load the catalog (HTTP ${response.status}).`);
	try {
		const catalog: Catalog = await response.json();
		if (catalog.version !== 1 || !Number.isFinite(Date.parse(catalog.generatedAt)) ||
			!Array.isArray(catalog.books) || !Array.isArray(catalog.series) ||
			new Set(catalog.books.map(book => book.id)).size !== catalog.books.length) throw new Error();
		return { generatedAt: catalog.generatedAt, sourceSnapshotAt: catalog.sourceSnapshotAt, rows: listingRows(catalog) };
	} catch {
		throw new Error('Could not read the catalog. Try refreshing it.');
	}
}
