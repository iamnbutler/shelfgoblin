export type ReleaseMode = 'upcoming' | 'year' | 'unknown';
type Alternative = { mode: 'year' | 'unknown'; year: string };

/** The caller resolves edition evidence and applies the reader's filters first.
 * Offer another period only if it contains a matching edition. */
export function releasePeriod<T extends { title: string; releaseDate: string | null }>(
	matches: readonly T[], today: string, mode: ReleaseMode, choice: string, month: string
) {
	const year = choice || today.slice(0, 4);
	const books = matches.filter(({ releaseDate: date }) => {
		if (mode === 'unknown') return !date;
		if (!date) return false;
		if (mode === 'upcoming') return date >= today;
		return date.startsWith(year) && (month === 'all' || date.slice(5, 7) === month);
	}).sort((a, b) => (a.releaseDate ?? '').localeCompare(b.releaseDate ?? '') || a.title.localeCompare(b.title));

	const available = new Set(matches.flatMap(b => b.releaseDate ? [b.releaseDate.slice(0, 4)] : []));
	let alternative: Alternative | null = null;
	if (!books.length && matches.length) {
		const latest = [...available].sort().reverse();
		const target = (mode === 'year' && available.has(year) ? year : undefined)
			?? latest.find(y => y <= today.slice(0, 4)) ?? latest.at(-1);
		alternative = target ? { mode: 'year', year: target } : { mode: 'unknown', year: '' };
	}
	// Keep the selected year in the menu while filtering, even if it is empty.
	available.add(year);
	return { year, years: [...available].sort().reverse(), books, alternative };
}
