<script lang="ts">
	import type { HealthCheck } from '$lib/catalog-health';
	import Icon from '../components/Icon.svelte';
	import CheckStatus from './CheckStatus.svelte';
	import { formatDate, safeSourceUrl, sourceHost } from './health-view';

	let { checks }: { checks: HealthCheck[] } = $props();
</script>

<ul class="checks">
	{#each checks as check (check.id)}
		{@const source = safeSourceUrl(check.sourceUrl)}
		<li>
			<strong>{check.label}</strong>
			<CheckStatus status={check.status} />
			<p>{check.explanation}</p>
			<div>
				{check.available ? 'Data on file' : 'No data on file'}
				{#if check.observedAt} · {formatDate(check.observedAt)}{/if}
				{#if check.dueAt} · Due {formatDate(check.dueAt)}{/if}
				{#if source}
					<a href={source} target="_blank" rel="external noreferrer">
						{sourceHost(source)} <Icon name="external" size={12} />
						<span class="visually-hidden"> ({check.label}, opens in a new tab)</span>
					</a>
				{/if}
			</div>
		</li>
	{/each}
</ul>

<style>
	.checks { list-style: none; padding: 0; margin: 0; }
	li { display: grid; grid-template-columns: 12rem 6rem 1fr minmax(13rem, 23%); gap: 12px; padding-block: 9px; border-top: 1px solid var(--rule); }
	p, div { color: var(--secondary); }
	a { display: flex; width: fit-content; align-items: center; gap: 5px; }
	@media (max-width: 68rem) {
		li { grid-template-columns: 1fr auto; gap: 5px; }
		p, div { grid-column: 1 / -1; }
	}
</style>
