<script setup lang="ts">
import { computed } from 'vue'

const props = withDefaults(
  defineProps<{
    value?: number
    max?: number
    label?: string
  }>(),
  { max: 1 },
)
const percent = computed(() => {
  if (props.value === undefined) return undefined
  if (!(props.max > 0)) return 0
  return Math.min(100, Math.max(0, (props.value / props.max) * 100))
})
</script>

<template>
  <div
    class="bar"
    :class="{ indeterminate: percent === undefined }"
    role="progressbar"
    :aria-valuemin="value === undefined ? undefined : 0"
    :aria-valuemax="value === undefined ? undefined : max"
    :aria-valuenow="value"
    :aria-label="label || undefined"
  >
    <div :style="percent === undefined ? undefined : { width: `${percent}%` }" />
  </div>
</template>

<style scoped>
.indeterminate > div {
  width: 40%;
  background: var(--mint);
  animation: progress-sweep 1.4s ease-in-out infinite alternate;
}
.indeterminate > div::after {
  content: none;
}
@keyframes progress-sweep {
  from { transform: translateX(0); }
  to { transform: translateX(150%); }
}
@media (prefers-reduced-motion: reduce) {
  .indeterminate > div {
    animation: none;
    transform: translateX(75%);
  }
}
</style>
