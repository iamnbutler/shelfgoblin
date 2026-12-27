<script lang="ts">
	import { genreLabels, type CatalogBook } from '../catalog';
	import { resolve } from '$app/paths';
	import Icon from '../components/Icon.svelte';
	import { formatDate, safeSourceUrl, sourceHost } from './health-view';
	import type { ListingRow } from './listings';

	let { rows }: { rows: ListingRow[] } = $props();
	let openId = $state<string | null>(null);
	function sourceChecks(sources: CatalogBook['sources']) {
		const entries = sources.map(source => {
			const name = source.name.toLowerCase() === 'audible' ? 'Audible' : source.name;
			return `${name} · ${formatDate(source.fetchedAt, true)}`;
		});
		return [...new Set(entries)];
	}
	function duration(minutes: number | null) {
		return minutes ? `${Math.floor(minutes / 60)}h ${minutes % 60}m` : 'Runtime unknown';
	}
</script>

<table class="records listings">
	<caption class="visually-hidden">Catalog listings and recording evidence</caption>
	<thead>
		<tr>
			<th scope="col">Title and series</th><th scope="col">Author</th>
			<th scope="col">Narration</th><th scope="col">Audio release</th>
			<th scope="col">Last check</th><th scope="col">Scope</th><th scope="col">Listing ID</th>
		</tr>
	</thead>
	<tbody>
		{#each rows as row (row.book.id)}
			{@const book = row.book}
			{@const expanded = openId === book.id}
			{@const id = `listing-${encodeURIComponent(book.id)}`}
			{@const url = safeSourceUrl(book.url)}
			<tr class:expanded>
				<th scope="row">
					<button class="record" aria-expanded={expanded} aria-controls={id}
						onclick={() => openId = expanded ? null : book.id}>
						<Icon name={expanded ? 'down' : 'chevron'} size={15} />
						<span><strong>{book.title}</strong>
							<small>{book.series || 'Standalone'}{book.seriesNumber != null ? ` · Book ${book.seriesNumber}` : ''}</small>
							<span class="visually-hidden"> Listing {book.id}</span>
						</span>
					</button>
				</th>
				<td data-label="Author">{book.author}</td>
				<td data-label="Narration">
					<span class:warn={!book.narrator}>{book.narrator || 'Unknown'}</span>
					<small>{duration(book.runtimeMinutes)}</small>
				</td>
				<td data-label="Audio release">
					<span class:warn={row.tags.unknown} class:good={row.tags.released}>{row.label}</span>
					{#if row.date}<small>{row.tags.overdue ? 'Preorder due ' : row.tags.unknown ? 'Listed ' : ''}{formatDate(row.date)}</small>{/if}
				</td>
				<td data-label="Last check">{formatDate(row.checked ?? null)}{#if row.tags.old}<small>Over 30 days</small>{/if}</td>
				<td data-label="Scope">{row.tags.indexed ? 'Indexed' : 'Genre review'}
					{#if row.tags.core || row.tags.litrpg}<small>{row.tags.core ? 'Core series' : 'LitRPG'}</small>{/if}
				</td>
				<td data-label="Listing ID"><code>{book.id}</code></td>
			</tr>
			<tr class="detail" hidden={!expanded} id={id}>
				<td colspan="7">
					{#if expanded}
						<div class="detail-heading">
							<h2>{book.subtitle || 'Listing evidence'}</h2>
							{#if row.work}
								<a href={resolve(`/inspector/?view=listings&q=${encodeURIComponent(row.work.id)}`)}>Work listings <Icon name="arrow" size={14} /></a>
							{/if}
							{#if row.series?.curated}
								<a href={resolve(`/inspector/?series=${encodeURIComponent(row.series.id)}`)}>Series checks <Icon name="arrow" size={14} /></a>
							{/if}
							{#if url}<a href={url} target="_blank" rel="external noreferrer">{sourceHost(url)} <Icon name="external" size={13} /><span class="visually-hidden"> (opens in a new tab)</span></a>{/if}
						</div>
						<dl class="facts">
							{#if row.work}<dt>Work ID</dt><dd><code>{row.work.id}</code></dd>{/if}
							{#if row.audio}
								<dt>Work status</dt><dd>{row.audio.workState}</dd>
								{#if row.audio.observed}<dt>Date observed</dt><dd>{formatDate(row.audio.observed, true)}</dd>{/if}
								{#if row.audio.overdue}<dt>Preorder</dt><dd>The last check was before the listed release date.</dd>{/if}
							{/if}
							{#if book.subgenres.length}<dt>Genres</dt><dd>{book.subgenres.map(genre => genreLabels[genre] ?? genre).join(', ')}</dd>{/if}
							<dt>Cover</dt><dd>{book.coverUrl ? 'Listed' : 'Missing'}</dd>
							<dt>Source checks</dt>
							<dd>
								{#each sourceChecks(book.sources) as entry}<p>{entry}</p>{:else}None{/each}
							</dd>
							{#if book.issues.length}<dt>Review notes</dt><dd>{book.issues.join(' · ')}</dd>{/if}
							<dt>Description</dt><dd>{#if book.descriptionSource}{book.descriptionSource.name} · {formatDate(book.descriptionSource.checkedAt)}{/if}
								<p>{book.description || 'Missing'}</p>
							</dd>
						</dl>
					{/if}
				</td>
			</tr>
		{/each}
	</tbody>
</table>
