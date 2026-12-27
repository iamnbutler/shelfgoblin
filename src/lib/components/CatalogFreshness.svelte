<script lang="ts">
	import { displayDate, validReleaseDate, type Catalog } from '$lib/catalog';

	let { catalog }: { catalog: Pick<Catalog, 'generatedAt' | 'sourceSnapshotAt'> } = $props();
	const instant = (value: string | null) => {
		if (typeof value !== 'string' || !validReleaseDate(value) ||
			!/[Tt].*(?:Z|[+-]\d{2}:\d{2})$/.test(value) || !Number.isFinite(Date.parse(value))) return null;
		return new Date(value).toISOString();
	};
	const built = $derived(instant(catalog.generatedAt));
	const checked = $derived(instant(catalog.sourceSnapshotAt));
</script>

<span class="freshness">
	{#if built}Catalog built <time datetime={built}>{displayDate(built)} at {built.slice(11, 16)} UTC</time> · {/if}
	Median source check {#if checked}<time datetime={checked}>{displayDate(checked)}</time>{:else}unknown{/if}
</span>
