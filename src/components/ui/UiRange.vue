<script setup lang="ts">
defineProps<{
  min?: number
  max?: number
  step?: number
  disabled?: boolean
}>()
const value = defineModel<number>({ required: true })
</script>

<template>
  <input v-model.number="value" class="range" type="range" :min="min" :max="max" :step="step" :disabled="disabled" />
</template>

<style scoped>
.range {
  display: block;
  width: 100%;
  min-width: 0;
  height: var(--space-5);
  margin: 0;
  accent-color: var(--color-accent);
}
.range:focus-visible {
  outline: var(--border-width) solid var(--color-accent);
  outline-offset: var(--space-1);
}
</style>
