<script setup lang="ts">
defineSlots<{ plot(): unknown; controls(): unknown }>()
</script>

<template>
  <div class="ml-plot">
    <div class="layout">
      <div class="plot-column"><slot name="plot" /></div>
      <div class="control-column"><slot name="controls" /></div>
    </div>
  </div>
</template>

<style scoped>
.ml-plot {
  container-type: inline-size;
  min-width: 0;
}
.layout {
  display: grid;
  gap: var(--space-4);
  align-items: start;
}
.plot-column,
.control-column {
  display: grid;
  align-content: start;
  gap: var(--space-4);
  min-width: 0;
}
.ml-plot :deep(.ml-card) {
  display: grid;
  align-content: start;
  gap: var(--space-3);
  min-width: 0;
  padding: clamp(var(--space-3), 2cqi, var(--space-5));
}
.ml-plot :deep(.ml-slider) {
  display: grid;
  gap: var(--space-1);
}
.ml-plot :deep(.ml-slider > span) {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: var(--space-2);
  font-weight: var(--weight-bold);
}
.ml-plot :deep(.ml-slider strong) {
  color: var(--color-accent-ink);
  font-family: var(--mono);
  font-variant-numeric: tabular-nums;
}
.ml-plot :deep(.ml-legend),
.ml-plot :deep(.ml-actions) {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--space-2) var(--space-3);
}
.ml-plot :deep(.ml-legend) {
  margin: 0;
  padding: 0;
  list-style: none;
  color: var(--muted);
  font-size: var(--text-sm);
}
.ml-plot :deep(.ml-legend li) {
  display: flex;
  align-items: center;
  gap: var(--space-2);
}
.ml-plot :deep(.ml-readout) {
  padding: var(--space-3);
  border-radius: var(--radius-lg);
  background: var(--bg);
  color: var(--text-2);
  font-family: var(--mono);
  font-size: var(--text-sm);
  font-variant-numeric: tabular-nums;
  overflow-wrap: anywhere;
}
.ml-plot :deep(.code-tutor .mascot) {
  width: var(--space-10);
  height: var(--space-10);
}
@container (min-width: 740px) {
  .layout {
    grid-template-columns: minmax(0, 1.9fr) minmax(260px, 1fr);
  }
}
</style>
