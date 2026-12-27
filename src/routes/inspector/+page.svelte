<script lang="ts">
	import { onMount, untrack } from 'svelte';
	import { asset, resolve } from '$app/paths';
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import type { CatalogHealth } from '$lib/catalog-health';
	import Icon from '$lib/components/Icon.svelte';
	import CheckStatus from '$lib/inspector/CheckStatus.svelte';
	import DataScore from '$lib/inspector/DataScore.svelte';
	import SeriesInspector from '$lib/inspector/SeriesInspector.svelte';
	import ListingTable from '$lib/inspector/ListingTable.svelte';
	import { checkGroups, fetchHealthSnapshot, formatDate, groupCoverage, seriesGroupedCheck, seriesRows, visibleSeries } from '$lib/inspector/health-view';
	import { evidence, fetchListings, orders, scopes, visibleListings } from '$lib/inspector/listings';
	import './inspector.css';

	const filters = { all: 'Any status', missing: 'Missing data', review: 'Needs review' };
	const sorts = { attention: 'Most issues', title: 'Title A–Z', completeness: 'Lowest completeness', evidence: 'Lowest evidence', freshness: 'Oldest source check' };
	const checks = { all: 'Any check', ...Object.fromEntries(checkGroups.map(item => [item.id, item.label])) };
	const pageSize = 50;
	const canonical = 'https://shelfgobl.in/inspector/';
	const title = 'Catalog inspector · Shelf Goblin';
	const description = 'Search Shelf Goblin listings, compare audiobook recordings and find gaps in the catalog’s source records.';

	let ready = $state(false);
	let report = $state.raw<CatalogHealth | null>(null);
	let catalog = $state.raw<Awaited<ReturnType<typeof fetchListings>> | null>(null);
	let loading = $state(true);
	let error = $state('');
	let request: AbortController | undefined;
	let search = $state<HTMLInputElement>();
	let refreshButton: HTMLButtonElement;
	let filtersOpen = $state(false);
	let resultBar = $state<HTMLDivElement>();

	// Static HTML has no query string. Apply deep links after hydration.
	const params = $derived(ready ? page.url.searchParams : new URLSearchParams());
	const listings = $derived(page.url.pathname.endsWith('/listings/') || params.get('view') === 'listings');
	const customized = $derived((listings ? ['scope', 'gap', 'order'] : ['check', 'status', 'sort']).some(key => params.has(key)));
	const selectedId = $derived(listings ? null : params.get('series'));
	const snapshot = $derived(listings ? catalog : report);
	const query = $derived(params.get('q') ?? '');
	const rows = $derived(report ? seriesRows(report) : []);
	const selected = $derived(rows.find(row => row.series.id === selectedId));
	const group = $derived(checkGroups.find(item => item.id === params.get('check')));
	const shown = $derived(visibleSeries(rows, option('status', filters, 'all'), query, option('sort', sorts, 'attention'), group));
	const matches = $derived(visibleListings(catalog?.rows ?? [], option('scope', scopes, 'all'), option('gap', evidence, 'all'), query, option('order', orders, 'series')));
	const count = $derived(listings ? matches.length : shown.length);
	const total = $derived(listings ? catalog?.rows.length ?? 0 : rows.length);
	const lastPage = $derived(Math.max(1, Math.ceil(count / pageSize)));
	const current = $derived(Math.min(lastPage, Math.max(1, Math.trunc(Number(params.get('page'))) || 1)));
	const start = $derived((current - 1) * pageSize);

	function option<T extends string>(name: string, options: Record<T, string>, fallback: T): T {
		const value = params.get(name);
		return value && Object.hasOwn(options, value) ? value as T : fallback;
	}
	function href(changes: Record<string, string | null>, keep = true) {
		const next = new URLSearchParams(keep ? params : undefined);
		for (const [key, value] of Object.entries(changes)) {
			if (value) next.set(key, value);
			else next.delete(key);
		}
		return next.size ? resolve(`/inspector/?${next}`) : resolve('/inspector/');
	}
	function update(key: string, value: string) {
		const url = new URL(page.url);
		url.searchParams.delete('page');
		if (value) url.searchParams.set(key, value);
		else url.searchParams.delete(key);
		void goto(url, { replaceState: true, keepFocus: true, noScroll: true });
	}
	function changePage(next: number) {
		if (next < 1 || next > lastPage) return;
		update('page', String(next));
		if (resultBar && resultBar.getBoundingClientRect().top < 0) {
			resultBar.scrollIntoView();
			resultBar.focus({ preventScroll: true });
		}
	}
	function reset() {
		const url = new URL(page.url);
		url.search = listings ? '?view=listings' : '';
		void goto(url, { replaceState: true, keepFocus: true, noScroll: true });
		filtersOpen = false;
		search?.focus();
	}

	async function refreshSnapshot() {
		request?.abort();
		const controller = new AbortController();
		request = controller;
		loading = true;
		error = '';
		const timeout = setTimeout(() => controller.abort(), 20_000);
		try {
			if (listings) {
				const next = await fetchListings(asset('/data/catalog.json'), controller.signal);
				if (controller === request) {
					if (catalog && catalog.generatedAt !== next.generatedAt) report = null;
					catalog = next;
				}
			} else {
				const next = await fetchHealthSnapshot(asset('/data/health.json'), controller.signal);
				if (controller === request) {
					if (report && report.generatedAt !== next.generatedAt) catalog = null;
					report = next;
				}
			}
		} catch (cause) {
			if (controller !== request) return;
			error = controller.signal.aborted ? 'The request timed out. Try again.' :
				cause instanceof Error && !(cause instanceof TypeError) ? cause.message : 'Check your connection and try again.';
		} finally {
			clearTimeout(timeout);
			if (controller === request) loading = false;
		}
	}
	onMount(() => {
		ready = true;
		const theme = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
		const original = theme?.content;
		if (theme) theme.content = '#171e28';
		return () => {
			if (theme && original) theme.content = original;
			request?.abort();
			request = undefined;
		};
	});
	$effect(() => {
		if (!ready) return;
		const cached = listings ? untrack(() => catalog) : untrack(() => report);
		request?.abort();
		request = undefined;
		error = '';
		filtersOpen = false;
		if (cached) loading = false;
		else void refreshSnapshot();
	});
</script>

<svelte:head>
	<title>{selected ? `${selected.series.title} · ` : listings ? 'All listings · ' : ''}{title}</title>
	<meta name="description" content={description} />
	<meta name="robots" content="noindex" />
	<link rel="canonical" href={canonical} />
	<meta property="og:type" content="website" />
	<meta property="og:url" content={canonical} />
	<meta property="og:title" content={title} />
	<meta property="og:description" content={description} />
	<meta property="og:image" content="https://shelfgobl.in/inspector.png" />
	<meta property="og:image:width" content="1200" />
	<meta property="og:image:height" content="630" />
	<meta property="og:image:alt" content="Shelf Goblin catalog inspector" />
	<meta name="twitter:card" content="summary_large_image" />
</svelte:head>

<div class="inspector">
	<a class="skip-link" href="#inspector-content">Skip to catalog</a>
	<header class="inspector-bar">
		<a class="reader-link" href={resolve('/')}>
			<Icon name="book" size={20} />Shelf Goblin<span class="visually-hidden"> reader</span>
		</a>
		<h1>Catalog inspector</h1>
		<nav aria-label="Catalog views">
			<a href={href({ q: query }, false)} aria-current={!listings ? 'page' : undefined}>Core series</a>
			<a href={href({ view: 'listings', q: query }, false)} aria-current={listings ? 'page' : undefined}>All listings</a>
		</nav>
		<div class="snapshot">
			{#if snapshot}<time datetime={snapshot.generatedAt}>{formatDate(snapshot.generatedAt, true)}</time>{/if}
			<button bind:this={refreshButton} aria-disabled={loading} onclick={() => { if (!loading) void refreshSnapshot(); }}>
				{loading ? 'Loading…' : 'Refresh'}
			</button>
		</div>
	</header>

	<main id="inspector-content" tabindex="-1">
		<p class="visually-hidden" role="status">{loading ? (listings ? 'Loading listings…' : 'Loading catalog checks…') : snapshot && !error ? `Loaded ${listings ? 'listings' : 'series checks'} from ${formatDate(snapshot.generatedAt, true)}.` : ''}</p>
		{#if error}
			<div class="snapshot-error" role="alert">
				<div><strong>{snapshot ? 'Refresh failed' : 'Catalog unavailable'}</strong> {error}
					{#if snapshot}<p>Still showing data from {formatDate(snapshot.generatedAt, true)}.</p>{/if}
				</div>
				<button onclick={() => { refreshButton.focus(); void refreshSnapshot(); }}>Try again</button>
			</div>
		{/if}
		{#if !snapshot && loading}
			<p class="empty">Loading {listings ? 'listings' : 'catalog checks'}…</p>
		{:else if selectedId && report}
			<a class="back" href={href({ series: null })}><Icon name="back" size={15} /> Back to series</a>
			{#if selected}
				{#key selected.series.id}<SeriesInspector series={selected.series} works={selected.works} />{/key}
			{:else}
				<h2>Series outside the core catalog</h2>
				<a href={href({ view: 'listings', q: selectedId }, false)}>Search all listings</a>
			{/if}
		{:else if snapshot}
			{#snippet pagination(position: 'above' | 'below')}
				{#if lastPage > 1}
					<nav aria-label={`Pages ${position} results`}>
						<button aria-label="Previous page" aria-disabled={current === 1} onclick={() => changePage(current - 1)}><Icon name="back" size={15} /></button>
						<span>Page {current} of {lastPage}</span>
						<button aria-label="Next page" aria-disabled={current === lastPage} onclick={() => changePage(current + 1)}><Icon name="arrow" size={15} /></button>
					</nav>
				{/if}
			{/snippet}
			<div class="catalog-toolbar" role="search" aria-label="Catalog">
				<label class="find">
					<Icon name="search" size={17} />
					<span class="visually-hidden">{listings ? 'Search title, series, author, narrator or ID' : 'Search series, author, book or ID'}</span>
					<input type="search" bind:this={search} value={query} oninput={event => update('q', event.currentTarget.value)}
						placeholder={listings ? 'Title, author, narrator or ID' : 'Series, author, book or ID'} autocomplete="off" spellcheck="false" />
				</label>
				<button class="filter-toggle" aria-expanded={filtersOpen} aria-controls="catalog-options" onclick={() => filtersOpen = !filtersOpen}>
					<Icon name="filter" size={16} /> {customized ? 'Filters on' : 'Filters'}
				</button>
				{#snippet selector(label: string, key: string, options: Record<string, string>, fallback: string)}
					{@const selectedOption = option(key, options, fallback)}
					<label>{label}
						<span class="choice">
							<span class="choice-text" aria-hidden="true">{options[selectedOption]}</span>
							<select value={selectedOption} onchange={event => update(key, event.currentTarget.value === fallback ? '' : event.currentTarget.value)}>
								{#each Object.entries(options) as [value, name]}<option {value}>{name}</option>{/each}
							</select>
							<Icon name="down" size={15} />
						</span>
					</label>
				{/snippet}
				<div id="catalog-options" class:open={filtersOpen}>
					{#if listings}
						{@render selector('Scope', 'scope', scopes, 'all')}
						{@render selector('Evidence', 'gap', evidence, 'all')}
						{@render selector('Sort', 'order', orders, 'series')}
					{:else}
						{@render selector('Gaps in', 'check', checks, 'all')}
						{@render selector('Status', 'status', filters, 'all')}
						{@render selector('Sort', 'sort', sorts, 'attention')}
					{/if}
					<button onclick={reset}>Reset</button>
				</div>
			</div>
			<div class="result-bar" bind:this={resultBar} tabindex="-1">
				<strong role="status">{count ? `${start + 1}–${Math.min(start + pageSize, count)} of ` : ''}{count.toLocaleString('en')} {listings ? (count === 1 ? 'listing' : 'listings') : 'series'}{#if count < total}<span> ({total.toLocaleString('en')} total)</span>{/if}</strong>
				{#if listings && catalog}
					<span class="summary">
						<span>Median source check {formatDate(catalog.sourceSnapshotAt)}</span>
						<span>{catalog.rows.filter(row => row.tags.old || row.tags.unseen).length.toLocaleString('en')} due for a check</span>
					</span>
				{:else if report}
					<span class="summary">
						<span>{report.totals.confirmedAudioWorks} of {report.totals.works} works with verified audio</span>
						<span>Mean completeness {Math.round(report.totals.meanCompleteness)}%</span>
						<span>Mean evidence {Math.round(report.totals.meanEvidenceQuality)}%</span>
					</span>
				{/if}
				{@render pagination('above')}
			</div>

			{#if !count}
				<div class="empty">
					<h2>{total ? 'No matches' : 'No records in this snapshot'}</h2>
					{#if total}<button onclick={reset}>Clear search and filters</button>{/if}
					{#if !listings}<a href={href({ view: 'listings', q: query }, false)}>Search all listings</a>{/if}
				</div>
			{:else if listings}
				<ListingTable rows={matches.slice(start, start + pageSize)} />
			{:else}
				<table class="records">
					<caption class="visually-hidden">Core series. Counts show works with current checks.</caption>
					<thead>
						<tr>
							<th scope="col">Series and author</th><th scope="col">Data</th><th scope="col">Evidence</th>
							{#each checkGroups as item (item.id)}<th scope="col">{item.label}</th>{/each}
						</tr>
					</thead>
					<tbody>
						{#each shown.slice(start, start + pageSize) as row (row.series.id)}
							<tr>
								<th scope="row">
									<a class="record" href={href({ series: row.series.id })}>
										<span><strong>{row.series.title}</strong><small>{row.series.author} · {row.works.length} {row.works.length === 1 ? 'work' : 'works'}</small></span>
										<Icon name="chevron" size={14} />
									</a>
								</th>
								<td data-label="Data"><DataScore score={row.series.completeness} label="Data completeness" /></td>
								<td data-label="Evidence"><DataScore score={row.series.evidenceQuality} label="Evidence quality" /></td>
								{#each checkGroups as item (item.id)}
									{@const check = seriesGroupedCheck(row.series, item)}
									{@const coverage = groupCoverage(row.works, item)}
									<td data-label={item.label}>
										<CheckStatus status={check.status} label={item.id === 'audio' && check.status === 'present' ? 'Verified' : undefined} />
										<small>{item.id === 'audio' ? row.series.confirmedAudioWorks : coverage.current} / {coverage.total} {item.id === 'audio' ? 'verified' : 'current'}</small>
									</td>
								{/each}
							</tr>
						{/each}
					</tbody>
				</table>
			{/if}
			{#if lastPage > 1}
				<div class="result-bar bottom">{@render pagination('below')}</div>
			{/if}
		{/if}

		{#if !listings && report}
			<details class="definitions">
				<summary>How checks work</summary>
				<p>Missing means the catalog lacks data. Unknown means the available evidence is inconclusive. Stale checks need a new observation.</p>
				<dl class="facts">
					<dt>Data completeness</dt><dd>{report.definitions.completeness}</dd>
					<dt>Evidence quality</dt><dd>{report.definitions.evidenceQuality}</dd>
					<dt>Verified audio</dt><dd>{report.definitions.audio}</dd>
					<dt>Cover evidence</dt><dd>{report.definitions.cover}</dd>
					<dt>Reader samples</dt><dd>{report.definitions.readerAdequacy}</dd>
					<dt>Bibliography</dt><dd>{report.definitions.bibliography}</dd>
				</dl>
			</details>
		{/if}
	</main>
</div>
