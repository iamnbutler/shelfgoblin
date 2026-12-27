import { describe, expect, it } from 'vitest';
import { explicitEditionKind, explicitVolumeNumbers, hasExplicitLaterVolume, listingEdition, listingVolume, isCalendarEdition } from './edition.js';

describe('explicit volume labels', () => {
	it.each([
		['The Last Portal Jumper: Book 5', '', [5]],
		['Beef Cutlets and the Bandit King\'s Treasure', 'Campfire Cooking in Another World with My Absurd Skill, Volume 10', [10]],
		['Unintended Cultivator: Volume 9', '', [9]],
		['A New Journey', 'Series Name, Vol. 3', [3]],
		['A New Journey: Part IV', '', [4]],
		['A New Journey', 'Series Name, Book IX', [9]],
		['A New Journey', 'Series Name, volume xi', [11]],
		['A New Journey', 'Book #2', [2]],
		['A New Journey', 'Book 2.5', [2.5]],
		['A New Journey: Book I', 'Book 1', [1]],
		['A New Journey: Book I', 'Part II', [1, 2]]
	] as const)('reads only explicit numbers in %s / %s', (title, subtitle, numbers) => {
		expect(explicitVolumeNumbers({ title, subtitle })).toEqual(numbers);
		expect(hasExplicitLaterVolume({ title, subtitle })).toBe(numbers.some(number => number > 1));
	});

	it.each(['12 Miles Below', '1984', '1% Lifesteal', 'The Book of the Dead', 'Part of the Family', 'The Complete Mage', 'Book Club', 'Volume of Magic', 'Book IIV', 'Book IIII'])('does not invent an ordinal from %s', title => {
		expect(explicitVolumeNumbers({ title })).toEqual([]);
		expect(hasExplicitLaterVolume({ title })).toBe(false);
	});
});

describe('explicit edition labels', () => {
	it.each([
		['Way of the Immortals: The Complete 4-Book Series', 'Isekai Cultivation Fantasy'],
		['Dungeon Exploiters Bundle', 'The Complete GameLit Series'],
		['Station Cores Complete Compilation', ''],
		['Dungeon Crafting Series Books 1 Through 3', ''],
		['Holiday Dungeon Core: Novella 1-5', ''],
		['Series Name', 'Books I–III'],
		['Series Name', 'Volumes 1 and 2'],
		['The Collected Stories', ''],
		['2026 LitRPG Anthology', ''],
		['Series Name', 'Boxed Set'],
		['Series Name', 'Omnibus Edition'],
		['A Publisher’s Pack 5', ''],
		["One: Publisher's Pack", 'LitRPG'],
		['The Journey', 'The Journey, Book 9, 10'],
		['An Adventure Vol 5, 6, 7', ''],
		['An Adventure', 'Books 8, 9, and 10']
	])('identifies the collection %s / %s', (title, subtitle) => {
		expect(explicitEditionKind({ title, subtitle })).toBe('collection');
	});

	it.each([
		'In Other Worlds - A LitRPG, GameLit, and Fantasy Podcast',
		'Don’t Gaslight Me, Jesus: A Dungeon Crawler Carl Podcast'
	])('identifies the explicitly named podcast %s', title => {
		expect(explicitEditionKind({ title })).toBe('podcast');
	});

	it('requires the matching number of volumes before treating a trilogy or duology title as a collection', () => {
		expect(explicitEditionKind({ title: 'Open Seas Trilogy', seriesSequence: '1-3' })).toBe('collection');
		expect(explicitEditionKind({ title: 'Song Duology', seriesSequence: '8–9' })).toBe('collection');
		for (const seriesSequence of ['1-2', '1', '3-1', 'part 1-3', undefined])
			expect(explicitEditionKind({ title: 'Open Seas Trilogy', seriesSequence })).toBeNull();
		expect(explicitEditionKind({ title: 'A Story', seriesSequence: '1-3' })).toBeNull();
	});
	it('uses retained retailer type for an otherwise ambiguous radio title', () => {
		expect(explicitEditionKind({ title: 'Dungeon Crawlers Radio' })).toBeNull();
		expect(explicitEditionKind({ title: 'Dungeon Crawlers Radio', contentType: 'Podcast' })).toBe('podcast');
		expect(explicitEditionKind({ title: 'Dungeon Crawlers Radio', contentDeliveryType: 'PodcastParent' })).toBe('podcast');
		expect(explicitEditionKind({ title: 'Episode 12', contentDeliveryType: 'PodcastEpisode' })).toBe('podcast');
	});

	it.each(['Dramatized Adaptation', 'Dramatised Adaptation', 'GraphicAudio', 'Full-Cast Recording'])('identifies %s as an adaptation', subtitle => {
		expect(explicitEditionKind({ title: 'The Grand Game', subtitle })).toBe('dramatized');
	});

	it.each([
		['The Wandering Inn', 'The Wandering Inn Series, Book 1: Parts 1 and 2'],
		['Dungeon Player', 'Glendaria Awakens Trilogy, Book 1'],
		['Lost Soul', 'The Tian Trilogy, Book 1'],
		['Traveller’s Trial', 'The Traveller’s Trilogy, Book 1'],
		['12 Miles Below', 'A Progression Fantasy'],
		['The Complete Mage', ''],
		['A Collection of Debts', ''],
		['A Bundle of Trouble', ''],
		['The Podcast Murders', 'A Mystery Novel'],
		['Radio Silence', 'A Novel'],
		['The Publisher’s Pack Horse', 'Book 1, 2nd Edition'],
		['A Trilogy', 'Book 1, 3'],
		['Chapter', 'Book 1,000'],
		['A Story', 'Parts 1, 2'],
		['A Story', 'Book 1, 2026'],
		['Season', 'Book 1, 2 installments']
	])('does not infer a format from ordinary title words in %s / %s', (title, subtitle) => {
		expect(explicitEditionKind({ title, subtitle })).toBeNull();
	});
});

describe('listing format and release calendar', () => {
	it.each([
		['Dungeon Crawlers Radio', 'podcast', 'podcast', false, null],
		['The Primal Podcast', 'audiobook', 'podcast', false, null],
		['Reader Edition', 'collection', 'collection', true, null],
		['A Puzzle, Books 1-3', 'audiobook', 'collection', true, null],
		['A Puzzle', 'dramatized', 'dramatized', true, 3],
		['A Puzzle', 'audiobook', 'audiobook', true, 3]
	] as const)('uses the format of %s (%s)', (title, edition, kind, calendar, volume) => {
		const book = { title, edition, seriesNumber: 3 };
		expect(listingEdition(book)).toBe(kind);
		expect(isCalendarEdition(book)).toBe(calendar);
		expect(listingVolume(book)).toBe(volume);
		expect(book.seriesNumber).toBe(3);
	});
});
