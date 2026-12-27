import { FEATURE_TAXONOMY_VERSION, signalIsPresent, type CatalogBook, type ReaderFilters } from './catalog.js';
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
	const evidence = book.featureEvidence;
	const reviewed = evidence?.taxonomyVersion === FEATURE_TAXONOMY_VERSION && Number.isFinite(Date.parse(evidence.reviewedAt)) &&
		!!book.features?.length && URL.canParse(evidence.sourceUrl) && /^https?:\/\//i.test(evidence.sourceUrl) &&
		!new URL(evidence.sourceUrl).username && !new URL(evidence.sourceUrl).password;
	if (work.verified && (series.curated || reviewed)) return true;

	// Broader listings need independent genre evidence and an assessment of
	// this artwork. A historical observation cannot clear a content warning.
	if (!book.narrator?.trim() || !book.description.trim() || !cover ||
		cover.level !== 'none' || !(cover.confidence >= 0.8) || cover.signal.verdict !== 'absent') return false;
	const genre = book.assessment?.genre;
	if (genre) {
		return (genre.value === 'litrpg' || genre.value === 'progression') && genre.confidence >= 0.8 &&
			quality.verdict === 'absent' && quality.confidence >= 0.7;
	}
	// A current visual check can also admit an explicitly labelled title.
	// Leave general words like "crafting", "system" and "dungeon" out.
	return cover.current === true && book.description.trim().length >= 100 && /\b(?:lit[ -]?rpg|gamelit|progression fantasy|isekai|xianxia|wuxia|dungeon core)\b/i
		.test([book.title, book.subtitle, book.series].join(' '));
}
