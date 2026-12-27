<script lang="ts">
	import type { HealthStatus } from '$lib/catalog-health';
	import { statusLabels } from './health-view';
	let { status, label }: { status: HealthStatus; label?: string } = $props();
</script>

<span class={status}>{label ?? statusLabels[status]}</span>

<style>
	span { font-weight: 500; }
	.present { color: var(--good); }
	.missing { color: var(--warn); }
	.unknown { color: var(--secondary); }
	.stale { color: var(--stale); }
</style>
