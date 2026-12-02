<script setup lang="ts">
import { onMounted, onBeforeUnmount, shallowRef, useTemplateRef, watch } from 'vue'
import { useDesktopUpdates } from '../../stores/updates.ts'
import { projectT } from '../../lib/project-i18n.ts'
import { copyBrowserChecks } from '../../lib/project-preview.ts'
import type { ProjectPreview } from '../../lib/project-preview.ts'
import type { BrowserCheck } from '../../lib/project-checks.ts'
import type { TestRun } from '../../domain.ts'
import { UiButton, UiSpinner } from '../ui/index.ts'

const props = defineProps<{ workspace: string; visible: boolean; covered: boolean; busy: boolean }>()
defineEmits<{ refresh: [] }>()
const updates = useDesktopUpdates()
const bridge = window.thinklingProjectPreview
const preview = shallowRef<ProjectPreview | null>(null)
const rendered = shallowRef(false)
const error = shallowRef('')
const viewport = useTemplateRef<HTMLDivElement>('viewport')
let observer: ResizeObserver
let frame = 0
let disposed = false

function measure() {
  cancelAnimationFrame(frame)
  frame = requestAnimationFrame(() => {
    if (!preview.value || !viewport.value) return
    const { x, y, width, height, bottom } = viewport.value.getBoundingClientRect()
    const footer = viewport.value.closest('.lesson')?.querySelector(':scope > footer')?.getBoundingClientRect()
    const bottomLimit = Math.min(window.innerHeight, footer?.top ?? window.innerHeight)
    // A native child view sits above the app's HTML. Hide it while covered or scrolled out.
    const visible = rendered.value && props.visible && !props.covered && !updates.showStartupPrompt
      && y >= 0 && bottom <= bottomLimit
    bridge.resize(preview.value.id, { x, y, width: visible ? width : 0, height }).catch((failure) => {
      if (!disposed) error.value = String(failure.message || failure)
    })
  })
}

async function run(checks?: BrowserCheck[]): Promise<TestRun | null> {
  if (!bridge) return { results: [], exitCode: -1, compileError: projectT('Open the desktop app to preview the project and run browser checks.') }
  error.value = ''
  try {
    if (!preview.value) {
      const opened = await bridge.open(props.workspace)
      if (disposed) {
        await bridge.close(opened.id)
        return null
      }
      preview.value = opened
    }
    const result = await bridge.run(preview.value.id, checks ? copyBrowserChecks(checks) : undefined)
    if (disposed) return null
    rendered.value = result.rendered
    error.value = result.run?.compileError || ''
    return result.run ?? null
  } catch (failure) {
    if (disposed) return null
    error.value = String(failure.message || failure)
    return { results: [], exitCode: -1, compileError: error.value }
  } finally {
    if (!disposed) measure()
  }
}

async function openDevTools() {
  try {
    if (preview.value) await bridge.devTools(preview.value.id)
  } catch (failure) {
    if (!disposed) error.value = String(failure.message || failure)
  }
}

onMounted(() => {
  observer = new ResizeObserver(measure)
  observer.observe(viewport.value)
  window.addEventListener('resize', measure)
  window.addEventListener('scroll', measure, true)
})
watch(() => [props.visible, props.covered, updates.showStartupPrompt], measure, { flush: 'post' })
onBeforeUnmount(() => {
  disposed = true
  cancelAnimationFrame(frame)
  observer?.disconnect()
  window.removeEventListener('resize', measure)
  window.removeEventListener('scroll', measure, true)
  if (preview.value) void bridge.close(preview.value.id).catch(console.error)
})
defineExpose({ run })
</script>

<template>
  <div class="project-preview">
    <div v-if="bridge" class="toolbar">
      <code class="address">{{ preview?.address || projectT('Project preview') }}</code>
      <UiButton size="sm" :title="projectT('Open Chromium DevTools')" :disabled="!rendered || busy" @click="openDevTools">DevTools</UiButton>
      <UiButton size="sm" :disabled="busy" @click="$emit('refresh')">{{ projectT('Build preview') }}</UiButton>
    </div>
    <div v-if="error" class="build-error" role="status">
      <span v-if="rendered">{{ projectT('The preview shows the last successful build.') }}</span>
      <pre>{{ error }}</pre>
    </div>
    <div ref="viewport" class="viewport">
      <span v-if="!bridge">{{ projectT('Open the desktop app to preview the project and run browser checks.') }}</span>
      <span v-else-if="!rendered && busy" role="status"><UiSpinner size="sm" /> {{ projectT('Building the project…') }}</span>
    </div>
  </div>
</template>

<style scoped>
.project-preview { display: flex; flex-direction: column; min-height: 0; height: 100%; }
.toolbar { display: flex; align-items: center; gap: .45rem; padding: .35rem .7rem; border-bottom: 1px solid var(--divider); }
.address { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; font-size: .75rem; white-space: nowrap; color: var(--text-3); }
.build-error { color: var(--red-light); padding: .45rem .7rem; font-size: .8rem; }
.build-error pre { margin: .2rem 0 0; max-height: 70px; overflow: auto; white-space: pre-wrap; overflow-wrap: anywhere; }
.viewport { flex: 1; min-height: 0; display: grid; place-items: center; padding: 0; text-align: center; }
.viewport span { padding: .8rem; }
</style>
