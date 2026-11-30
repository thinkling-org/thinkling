<script setup lang="ts">
// Shown before a lesson whose code exercises run in Docker while Docker is not running.
// "Start Docker" runs the setup job that launches Docker Desktop and waits until it answers.
import { t } from '../../lib/i18n.ts'
import { computed, onMounted, onScopeDispose, watch } from 'vue'
import { useSetupJobs } from '../../composables/useSetupJobs.ts'
import { useApp } from '../../stores/app.ts'
import { UiButton, UiCard, UiSpinner } from '../ui/index.ts'

const props = defineProps({
  providerName: { type: String, required: true },
  /** The lesson is already generated with Docker tasks: without Docker they cannot run at all. */
  generated: Boolean,
})
const emit = defineEmits<{ ready: []; skip: [] }>()
const app = useApp()
const { status, startError, recheck, startJob, job, running } = useSetupJobs()

const starting = computed(() => running('docker-start'))
const startJobState = computed(() => job('docker-start'))
const canAutoStart = computed(() => !!status.value?.docker.help.autoStart)
const installed = computed(() => status.value?.docker.installed !== false)
const problem = computed(() => {
  const state = startJobState.value
  if (startError.value) return startError.value
  if (state?.status === 'error') return state.error || state.message || ''
  if (state?.status === 'action-required') return state.message || state.step || ''
  return ''
})
const lastLine = computed(() => startJobState.value?.log?.at(-1) || '')

let pollTimer: ReturnType<typeof setTimeout> | undefined
let checking = false
let disposed = false

// Probe the sandbox while this prompt is open, independently of setup jobs and provider checks.
async function checkDocker() {
  if (disposed || checking || app.docker?.available) return
  clearTimeout(pollTimer)
  checking = true
  try {
    return await app.refreshDockerStatus()
  } finally {
    checking = false
    if (!disposed && !app.docker?.available) pollTimer = setTimeout(checkDocker, 2000)
  }
}

watch(() => app.docker?.available, (available) => {
  if (available) emit('ready')
}, { immediate: true })
onMounted(checkDocker)
onScopeDispose(() => {
  disposed = true
  clearTimeout(pollTimer)
})

async function checkAgain() {
  const docker = await checkDocker()
  if (!disposed && docker && !docker.available) await recheck()
}
</script>

<template>
  <main class="docker-prompt">
    <UiCard class="status-card">
      <svg class="whale" aria-hidden="true" width="64" height="64" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
        <path d="M3 12h15.5c1.2 0 2.2-.6 2.5-1.6.5.1 1 0 1.5-.3-.2-.9-.9-1.4-1.7-1.5-.3-1-1-1.6-1.8-1.8-.3 1-.1 2 .4 2.7" />
        <path d="M3 12c0 4 3 7 8 7 4.5 0 7.5-2.4 8.8-6.6" />
        <path d="M5 9h2.5v3M8 9h2.5v3M11 9h2.5v3M8 6h2.5v3M11 6h2.5v3" />
      </svg>
      <h1>{{ t('Start Docker') }}</h1>
      <p class="lead">
        {{ generated
          ? t('This lesson runs its code exercises in Docker. Without it, they cannot run.')
          : t('Code exercises in this lesson run real tests in Docker. Without it, {0} only reads your code and grades it.', [providerName]) }}
      </p>

      <div v-if="starting" class="progress" role="status">
        <UiSpinner size="sm" />
        <div>
          <span>{{ t('Starting Docker… This can take up to 2 minutes.') }}</span>
          <code v-if="lastLine">{{ lastLine }}</code>
        </div>
      </div>
      <p v-else-if="problem" class="error" role="alert">{{ problem }}</p>
      <p v-else-if="status && !installed" class="hint">{{ t('Docker is not installed. You can install it in Settings.') }}</p>
      <p v-else-if="status && !canAutoStart" class="hint">{{ t('Open Docker Desktop. The lesson will open automatically when Docker is ready.') }}</p>

      <div class="actions">
        <UiButton v-if="!installed" to="/settings">{{ t('Open Settings') }}</UiButton>
        <UiButton v-else-if="canAutoStart" variant="primary" :disabled="starting" @click="startJob('docker-start')">
          <UiSpinner v-if="starting" size="sm" />{{ t('Start Docker') }}
        </UiButton>
        <UiButton :variant="canAutoStart || !installed ? 'default' : 'primary'" :disabled="starting" @click="checkAgain">{{ t('Check again') }}</UiButton>
      </div>
      <button type="button" class="link-btn skip" :disabled="starting" @click="emit('skip')">
        {{ generated ? t('Open the lesson anyway') : t('Continue without Docker') }}
      </button>
    </UiCard>
  </main>
</template>

<style scoped>
.docker-prompt {
  flex: 1;
  display: grid;
  place-items: center;
  padding: var(--space-6) var(--space-4);
}
.status-card {
  width: min(100%, 36rem);
  display: grid;
  justify-items: center;
  gap: 14px;
  padding: clamp(var(--space-5), 5vw, 44px);
  text-align: center;
}
.status-card h1 {
  font-size: clamp(1.375rem, 4vw, 1.75rem);
}
.whale {
  color: var(--color-info);
}
.lead,
.hint {
  margin: 0;
  color: var(--text-3);
  line-height: 1.55;
}
.progress {
  display: flex;
  align-items: center;
  gap: var(--space-3);
  max-width: 100%;
  padding: 10px 14px;
  border: 1px solid var(--border);
  border-radius: var(--radius-lg);
  background: var(--bg-deep);
  text-align: start;
}
.progress code {
  display: block;
  color: var(--muted);
  font-size: 0.8125rem;
  overflow-wrap: anywhere;
}
.error {
  margin: 0;
  color: var(--color-danger-ink);
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}
.actions {
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  gap: var(--space-2);
}
.skip {
  color: var(--muted);
}
</style>
