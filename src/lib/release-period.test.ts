import { describe, expect, it } from 'vitest';
import { releasePeriod } from './release-period';

const first = { title: 'First', releaseDate: '2025-03-15' };
const second = { title: 'Second', releaseDate: '2027-01-01' };
const unknown = { title: 'Third', releaseDate: null };
const today = '2027-01-01';

describe('release calendar after search, content and following filters', () => {
	it('rolls the default year forward in an open tab while keeping explicit choices', () => {
		const books = [second, first];
		expect(releasePeriod(books, '2026-12-31', 'year', '', 'all').year).toBe('2026');
		expect(releasePeriod(books, today, 'year', '', 'all')).toMatchObject({ year: '2027', books: [second] });
		expect(releasePeriod(books, today, 'year', '2025', 'all')).toMatchObject({ year: '2025', books: [first] });
	});

	it('keeps today in Upcoming and sorts by the verified date and title', () => {
		const alsoToday = { ...second, title: 'Another' };
		expect(releasePeriod([second, unknown, first, alsoToday], today, 'upcoming', '', '12'))
			.toMatchObject({ books: [alsoToday, second], alternative: null });
	});

	it('suggests the latest matching past year when Upcoming is empty', () => {
		const result = releasePeriod([unknown, first, second], '2028-01-01', 'upcoming', '', 'all');
		expect(result.books).toEqual([]);
		expect(result.alternative).toEqual({ mode: 'year', year: '2027' });
	});

	it('can widen a month to a whole year without changing the matching set', () => {
		const result = releasePeriod([first, second], today, 'year', '2025', '12');
		expect(result.alternative).toEqual({ mode: 'year', year: '2025' });
		expect(releasePeriod([first, second], today, 'year', result.alternative!.year, 'all').books).toEqual([first]);
	});

	it('offers unknown dates only when real matches have no confirmed dates', () => {
		expect(releasePeriod([unknown], today, 'upcoming', '', 'all').alternative).toEqual({ mode: 'unknown', year: '' });
		expect(releasePeriod([unknown, second], today, 'unknown', '', 'all')).toMatchObject({ books: [unknown], alternative: null });
		expect(releasePeriod([second], today, 'unknown', '', 'all').alternative).toEqual({ mode: 'year', year: '2027' });
	});

	it('keeps a missing selected year in the menu and offers the earliest remaining future year', () => {
		const result = releasePeriod([second, { ...second, releaseDate: '2030-11-01' }], '2026-12-31', 'year', '2026', 'all');
		expect(result.years).toEqual(['2030', '2027', '2026']);
		expect(result.alternative).toEqual({ mode: 'year', year: '2027' });
	});

	it('never sends an empty search to a second empty view', () => {
		expect(releasePeriod([], today, 'year', '2025', '01')).toMatchObject({ books: [], alternative: null });
	});
});
