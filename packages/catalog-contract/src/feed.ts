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

	// Respect an unfinished marketing check on either admission path.
	if (book.marketingChecked === false || !book.narrator?.trim() || !book.description.trim()) return false;
	const matchingArt = !!cover && cover.level === 'none' && cover.confidence >= 0.8 && cover.signal.verdict === 'absent';
	if (book.assessment) return matchingArt && hasFeedAssessment(book);

	// Never use catalog support to override a weak or conflicting observation.
	if (book.coverAssessment && (!matchingArt || book.marketingChecked !== true)) return false;
	if (!book.listingSupport || book.scope !== 'indexed' || !book.coverUrl || book.retailerAudience ||
		book.issues.length || book.description.trim().length < 100 || !(book.runtimeMinutes && book.runtimeMinutes >= 120) ||
		Object.values(book.content).some(signal => signal.verdict === 'present')) return false;
	const receipts = work.listingEvidence?.filter(item => item.editionId === book.id);
	if (!book.releaseDate || receipts?.length !== 1 || receipts[0].releaseDate !== book.releaseDate ||
		!Number.isFinite(Date.parse(receipts[0].observedAt)) || receipts[0].observedAt.slice(0, 10) < book.releaseDate) return false;
	if (matchingArt && book.marketingChecked === true) return true;
	return book.listingSupport === 'catalog' && hasGenreDeclaration(book);
}

/** Model-based admission requires positive assessments for genre and listing quality. */
export function hasFeedAssessment(book: CatalogBook): boolean {
	const genre = book.assessment?.genre, quality = book.content.quality;
	return !!genre && (genre.value === 'litrpg' || genre.value === 'progression') && genre.confidence >= 0.8 &&
		quality.verdict === 'absent' && quality.confidence >= 0.7;
}

/** Prioritize explicit genre labels on substantial listings for review.
 * Leave general words like "crafting", "system" and "dungeon" out. */
export function hasGenreDeclaration(book: Pick<CatalogBook, 'title' | 'subtitle' | 'series' | 'description'>): boolean {
	return book.description.trim().length >= 100 && /\b(?:lit[ -]?rpg|game[ -]?lit|progression fantasy|isekai|xianxia|wuxia|dungeon core|system apocalypse|cultivation (?:novel|fantasy|adventure|saga))\b/i
		.test([book.title, book.subtitle, book.series].join(' '));
}
