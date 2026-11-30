<script setup lang="ts">
import { useTemplateRef } from 'vue'

/**
 * Single-line input, or a large textarea with `multiline`.
 * Other attributes (placeholder, aria-*, id…) fall through to the control.
 */
const model = defineModel<string>({ default: '' })
defineProps<{
  multiline?: boolean
  rows?: number | string
  type?: string
}>()
const control = useTemplateRef<HTMLInputElement | HTMLTextAreaElement>('control')
defineExpose({ focus: (options?: FocusOptions) => control.value?.focus(options) })
</script>

<template>
  <textarea v-if="multiline" ref="control" v-model="model" class="field" :rows="rows" />
  <input v-else ref="control" v-model="model" class="input" :type="type || 'text'" />
</template>
