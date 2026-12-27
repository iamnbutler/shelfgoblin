<script lang="ts">
	import type { SeriesHealth, WorkHealth } from '$lib/catalog-health';
	import { resolve } from '$app/paths';
	import Icon from '$lib/components/Icon.svelte';
	import CheckStatus from './CheckStatus.svelte';
	import Checks from './Checks.svelte';
	import DataScore from './DataScore.svelte';
	import { audioLabel, checkGroups, formatDate, groupedCheck, hasListing, percent, safeSourceUrl, sourceHost } from './health-view';

	let { series, works }: { series: SeriesHealth; works: WorkHealth[] } = $props();
	let gapsOnly = $state(false);
	let openWork = $state<string | null>(null);
	const visibleWorks = $derived(works.filter(work => !gapsOnly || work.checks.some(check => check.status !== 'present')));
	const missingWorks = $derived(works.filter(work => work.checks.some(check => check.status === 'missing')).length);
	const formats: Record<string, string> = { audiobook: 'Audiobook', ebook: 'Ebook', print: 'Print' };
	const audioOnly = $derived(works.every(work => work.formats.length === 1 && work.formats[0] === 'audiobook'));
	const bibliography = $derived(series.bibliography);
</script>

<div class="detail-heading">
	<h2>{series.title} <span>{series.author}</span></h2>
	{#if works.some(hasListing) || series.collectionListings}
		<a href={resolve(`/inspector/?view=listings&q=${encodeURIComponent(series.id)}`)}>Series listings <Icon name="arrow" size={14} /></a>
		<a href={resolve(`/?view=series&series=${encodeURIComponent(series.id)}`)}>Open in reader <Icon name="arrow" size={14} /></a>
	{/if}
</div>
<p class="totals">
	{series.confirmedAudioWorks} of {works.length} works with verified audio ·
	{#if series.collectionListings}{series.collectionListings} separate collection {series.collectionListings === 1 ? 'listing' : 'listings'} · {/if}
	{missingWorks} with missing data ·
	Data completeness {percent(series.completeness)}% ({series.completeness.earned}/{series.completeness.possible}) ·
	Evidence quality {percent(series.evidenceQuality)}% ({series.evidenceQuality.earned}/{series.evidenceQuality.possible})
</p>
<div class="review">
	<section>
		<h3>Needs attention <span>{series.issues.length} {series.issues.length === 1 ? 'issue' : 'issues'}</span></h3>
		{#each series.missingVolumes as gap (gap.number)}
			<p><CheckStatus status={gap.status} /> <strong>Volume {gap.number}</strong> · {gap.evidence === 'reviewed-bibliography' ? 'Reviewed bibliography' : 'Numbering needs review'}</p>
			<p>{gap.explanation}</p>
		{/each}
		{#snippet issues(start: number, end: number)}
			<ul>
				{#each series.issues.slice(start, end) as issue}
					<li><CheckStatus status={issue.status} /><span>{issue.message}</span></li>
				{/each}
			</ul>
		{/snippet}
		{#if series.issues.length}
			{@render issues(0, 4)}
			{#if series.issues.length > 4}
				<details><summary>{series.issues.length - 4} more {series.issues.length === 5 ? 'issue' : 'issues'}</summary>{@render issues(4, series.issues.length)}</details>
			{/if}
		{:else if !series.missingVolumes.length}
			<p>These checks found no gaps. Later volumes may still exist.</p>
		{/if}
	</section>
	<section>
		<h3>Audio bibliography <CheckStatus status={bibliography.status} /></h3>
		{#if bibliography.status === 'unknown' && !bibliography.expectedNumbers.length}
			<p>The catalog needs a reviewed list of the expected audio volumes.</p>
		{:else}
			<p>{bibliography.explanation}</p>
		{/if}
		{#if bibliography.expectedNumbers.length || bibliography.reviewedAt || bibliography.validUntil}
			<dl class="facts">
				{#if bibliography.expectedNumbers.length}<dt>Volumes</dt><dd>{bibliography.expectedNumbers.join(', ')}</dd>{/if}
				{#if bibliography.reviewedAt}<dt>Reviewed</dt><dd>{formatDate(bibliography.reviewedAt)}</dd>{/if}
				{#if bibliography.validUntil}<dt>Valid through</dt><dd>{formatDate(bibliography.validUntil, true)}</dd>{/if}
			</dl>
		{/if}
		{#each bibliography.sourceUrls as source, i (source)}
			{@const url = safeSourceUrl(source)}
			{#if url}
				<a href={url} target="_blank" rel="external noreferrer">{sourceHost(url)} <Icon name="external" size={12} /><span class="visually-hidden"> (source {i + 1}, opens in a new tab)</span></a>
			{/if}
		{/each}
	</section>
</div>

<details class="series-checks">
	<summary>Series checks ({series.checks.length})</summary>
	<Checks checks={series.checks} />
</details>

<div class="detail-heading">
	<h3>{audioOnly && works.length ? 'Audiobooks' : 'Books'} <span role="status">{gapsOnly ? `${visibleWorks.length} of ${works.length}` : works.length}</span></h3>
	<label><input type="checkbox" bind:checked={gapsOnly} /> Gaps and review only</label>
</div>
<table class="records">
	<caption class="visually-hidden">Books and checks for {series.title}, including works without verified audio</caption>
	<thead>
		<tr>
			<th scope="col">Book</th><th scope="col">Data</th><th scope="col">Evidence</th>
			{#each checkGroups as group (group.id)}<th scope="col">{group.label}</th>{/each}
		</tr>
	</thead>
	<tbody>
		{#each visibleWorks as work (work.id)}
			{@const expanded = openWork === work.id}
			{@const id = `checks-${encodeURIComponent(work.id)}`}
			<tr class:expanded>
				<th scope="row">
					<button class="record" aria-expanded={expanded} aria-controls={id} onclick={() => openWork = expanded ? null : work.id}>
						<Icon name={expanded ? 'down' : 'chevron'} size={15} />
						<span><strong>{work.number == null ? '' : `#${work.number} · `}{work.title}</strong>
							{#if !audioOnly}<small>{work.formats.map(format => formats[format] ?? format).join(' · ') || 'Format unknown'}</small>{/if}
						</span>
					</button>
				</th>
				<td data-label="Data"><DataScore score={work.completeness} kind="completeness" /></td>
				<td data-label="Evidence"><DataScore score={work.evidenceQuality} kind="evidence" /></td>
				{#each checkGroups as group (group.id)}
					{@const check = groupedCheck(work.checks, group)}
					<td data-label={group.label}>
						<CheckStatus status={check.status} label={group.id === 'audio' && check.status === 'present' ? 'Verified' : undefined} />
						{#if group.id === 'audio'}<small>{audioLabel(work)}</small>
						{:else if group.id === 'date' && work.audio.releaseDate}<small>{formatDate(work.audio.releaseDate)}</small>
						{:else if group.id === 'readers'}<small>{work.reader.selectedCount} usable / {work.reader.minimum} min.</small>{/if}
					</td>
				{/each}
			</tr>
			<tr class="detail" hidden={!expanded} id={id}>
				<td colspan={3 + checkGroups.length}>
					<div class="detail-heading">
						<h4>Checks for {work.title}</h4>
						<span>Data {work.completeness.earned}/{work.completeness.possible} · Evidence {work.evidenceQuality.earned}/{work.evidenceQuality.possible}</span>
						{#if work.audio.retainedEditionCount > 0}
							<span>{work.audio.confirmedEditionCount} of {work.audio.retainedEditionCount} audio editions verified</span>
							{#if hasListing(work)}
								<a href={resolve(`/inspector/?view=listings&q=${encodeURIComponent(work.id)}`)}>Work listings <Icon name="arrow" size={14} /></a>
							{:else}
								<span>No reader listing</span>
							{/if}
						{:else}
							<span>No audio retained</span>
						{/if}
					</div>
					{#if expanded}<Checks checks={work.checks} />{/if}
				</td>
			</tr>
		{:else}
			<tr class="detail"><td colspan={3 + checkGroups.length}>{gapsOnly ? 'No books need attention.' : 'No books on file for this series.'}</td></tr>
		{/each}
	</tbody>
</table>

<style>
	.review { display: grid; grid-template-columns: 1.25fr 1fr; padding: 14px 0 8px; gap: 28px; }
	.review p, .review li { color: var(--secondary); }
	.review ul { list-style: none; margin: 0; padding: 0; }
	.review li { display: grid; grid-template-columns: 5.5rem 1fr; padding: 2px 0; }
	.review h3 { margin-bottom: 6px; }
	.review a { margin-right: 14px; }
	.series-checks { border-block: 1px solid var(--rule); margin-bottom: 8px; }
	label { display: inline-flex; align-items: center; gap: 8px; cursor: pointer; }
	@media (max-width: 56rem) { .review { grid-template-columns: 1fr; gap: 14px; } }
</style>
