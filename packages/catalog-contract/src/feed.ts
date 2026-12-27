import { reviewedFeatures } from './recommend.js';
import { signalIsPresent, type CatalogBook, type ReaderFilters } from './catalog.js';
import type { CatalogSeries, CatalogWork } from './series.js';

/**
 * Promotion is separate from search eligibility. A tag from an old genre
 * search, a high star average and the absence of a warning are all weak
 * evidence. Only the actual opening edition can qualify a series.
 *
 * Always apply the reader's content preferences before this check. Nothing
 * here changes a content verdict, library membership or reading progress.
 */
export function fitsFeed(series: CatalogSeries, work: CatalogWork, book: CatalogBook, filters: ReaderFilters): boolean {
	const { quality, sexualized, explicit, harem } = book.content;
	if (signalIsPresent(quality)) return false;
	if ((filters.hideSexualized && sexualized.verdict === 'present') ||
		(filters.hideExplicit && explicit.verdict === 'present') ||
		(filters.hideHarem && harem.verdict === 'present')) return false;

	const cover = book.coverUrl && book.coverAssessment?.coverUrl === book.coverUrl ? book.coverAssessment : null;
	if (filters.hideSexualized && (cover?.level === 'sexualized' || cover?.level === 'explicit')) return false;
	if (work.verified && (series.curated || reviewedFeatures(book)?.size)) return true;

	// Broader listings need independent genre evidence and an assessment of
	// this artwork. A historical observation cannot clear a content warning.
	// Older snapshots did not provide a completion flag. An explicit partial
	// result cannot qualify while a separate marketing check is outstanding.
	if (book.marketingChecked === false) return false;
	if (!book.narrator?.trim() || !book.description.trim() || !cover ||
		cover.level !== 'none' || !(cover.confidence >= 0.8) || cover.signal.verdict !== 'absent') return false;
	return hasFeedAssessment(book);
}

/** A label can prioritize a check. Genre and listing quality both need an
 * actual assessment before an unreviewed opening can enter the feed. */
export function hasFeedAssessment(book: CatalogBook): boolean {
	const genre = book.assessment?.genre, quality = book.content.quality;
	return !!genre && (genre.value === 'litrpg' || genre.value === 'progression') && genre.confidence >= 0.8 &&
		quality.verdict === 'absent' && quality.confidence >= 0.7;
}

/** Prioritize explicit genre labels on substantial listings for review.
 * Leave general words like "crafting", "system" and "dungeon" out. */
export function hasGenreDeclaration(book: Pick<CatalogBook, 'title' | 'subtitle' | 'series' | 'description'>): boolean {
	return book.description.trim().length >= 100 && /\b(?:lit[ -]?rpg|gamelit|progression fantasy|isekai|xianxia|wuxia|dungeon core)\b/i
		.test([book.title, book.subtitle, book.series].join(' '));
}
