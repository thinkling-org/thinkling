<script setup lang="ts">
// Charts tab of the machine learning IDE: scores from thinkling.report() and figures from plt.show().
import { t, numberFormatter } from '../../lib/i18n.ts'
import { computed } from 'vue'
import type { PropType } from 'vue'
import type { RunArtifacts } from '../../domain.ts'

const props = defineProps({
  artifacts: { type: Object as PropType<RunArtifacts | null>, default: null },
  running: Boolean,
})
const format = numberFormatter({ maximumSignificantDigits: 4 })
const metrics = computed(() => Object.entries(props.artifacts?.metrics || {}))
const figures = computed(() => props.artifacts?.figures || [])
</script>

<template>
  <div class="ml-charts">
    <span v-if="running" class="muted">{{ t('Running in the container…') }}</span>
    <p v-else-if="!artifacts" class="muted">{{ t('Charts appear after you run the script. plt.show() sends each figure here.') }}</p>
    <template v-else>
      <div v-if="metrics.length" class="metrics">
        <div v-for="[name, value] in metrics" :key="name" class="metric">
          <span class="label">{{ name }}</span>
          <output>{{ format(value) }}</output>
        </div>
      </div>
      <figure v-for="(figure, i) in figures" :key="figure.name" class="figure">
        <img :src="figure.src" :alt="t('Figure {0} from the script', [i + 1])" />
        <figcaption class="muted">{{ t('Figure {0}', [i + 1]) }}</figcaption>
      </figure>
      <p v-if="!figures.length && !metrics.length" class="muted">{{ t('This run made no figures. Call plt.show() after plotting, or thinkling.report(r2=…) for scores.') }}</p>
    </template>
  </div>
</template>

<style scoped>
.ml-charts {
  display: grid;
  gap: var(--space-4, 16px);
  font-family: var(--font);
}
.metrics {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(140px, 1fr));
  gap: 8px;
}
.metric {
  display: grid;
  gap: 2px;
  padding: 10px 12px;
  border: 2px solid var(--border);
  border-radius: var(--radius-lg, 12px);
  background: var(--surface-2);
}
.metric output {
  font-size: var(--text-xl, 22px);
  font-weight: var(--weight-black, 900);
  font-variant-numeric: tabular-nums;
}
.figure {
  margin: 0;
  display: grid;
  gap: 4px;
  justify-items: start;
}
.figure img {
  max-width: 100%;
  border-radius: var(--radius-lg, 12px);
  background: #fff;
}
</style>
