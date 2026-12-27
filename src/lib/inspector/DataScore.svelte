<script lang="ts">
	import type { HealthScore } from '$lib/catalog-health';
	import { percent } from './health-view';
	let { score, label }: { score: HealthScore; label: string } = $props();
</script>

<strong><span class="visually-hidden">{label} </span>{percent(score)}%</strong>
<small>{score.earned} / {score.possible}<span class="visually-hidden"> checks</span></small>
