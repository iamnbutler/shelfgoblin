<script lang="ts">
	import type { HealthScore } from '$lib/catalog-health';
	import { percent } from './health-view';
	let { score, kind }: { score: HealthScore; kind: 'completeness' | 'evidence' } = $props();
	const value = $derived(percent(score));
</script>

<span class="score" class:evidence={kind === 'evidence'}>
	<span class="visually-hidden">{kind === 'evidence' ? 'Evidence quality' : 'Data completeness'}</span>
	<strong>{value}<span class="unit">%</span></strong>
	<span class="visually-hidden"> ({score.earned} of {score.possible} checks)</span>
	<span class="track" aria-hidden="true"><span style:width={`${value}%`}></span></span>
</span>

<style>
	.score { display: grid; gap: 6px; line-height: 1; }
	.unit { margin-left: 1px; font-size: .85em; font-weight: 400; color: var(--secondary); }
	.track { width: min(62px, 100%); height: 3px; background: var(--rule); border-radius: 1px; overflow: hidden; }
	.track > span { display: block; height: 100%; background: #62bdca; }
	.evidence .track > span { background: #a49bcf; }
</style>
