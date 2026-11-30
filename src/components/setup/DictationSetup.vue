<script setup lang="ts">
import { computed, shallowRef } from 'vue'
import { t } from '../../lib/i18n.ts'
import type { SetupJob, SetupStatus } from '../../domain.ts'
import JobLog from '../JobLog.vue'
import { UiButton, UiTag } from '../ui/index.ts'

const props = defineProps<{
  status: SetupStatus['dictation']
  job: SetupJob | null
  install: () => Promise<void>
}>()
defineSlots<{ actions(props: { installing: boolean }): unknown }>()

const starting = shallowRef(false)
const installing = computed(() => starting.value || props.job?.status === 'running')

async function start() {
  if (installing.value) return
  starting.value = true
  try {
    await props.install()
  } finally {
    starting.value = false
  }
}
</script>

<template>
  <div class="dictation-setup">
    <p>
      {{ t('Prefer speaking to typing? Use dictation to answer open questions aloud (the microphone next to the field or') }}
      <kbd>Alt+Shift+M</kbd>{{ t('). Speech is recognized locally by') }} <strong>Faster Whisper</strong>.
    </p>
    <ul v-if="!status.installed" class="requirements">
      <li>{{ t('Download size: about {0} MB (the small model and Python libraries).', [status.downloadMB]) }}</li>
      <li>
        {{ t('Requires Python 3.10–3.13:') }}
        <span v-if="status.python && status.pythonTested" class="success">{{ t('found') }} {{ status.python }}</span>
        <span v-else-if="status.python" class="warning">{{ t('found') }} {{ status.python }}{{ t(': newer than tested. Installation may fail. Install Python 3.12 or 3.13 if needed.') }}</span>
        <span v-else class="warning">{{ t('not found. Get it from') }} <a href="https://www.python.org/downloads/" target="_blank" rel="noopener">python.org</a></span>
      </li>
    </ul>
    <div class="actions">
      <UiTag :tone="status.installed ? 'green' : 'yellow'">{{ status.installed ? t('Dictation ready') : t('Not installed') }}</UiTag>
      <UiButton v-if="!status.installed" variant="primary" :disabled="!status.python" :loading="installing" @click="start">
        {{ installing ? t('Installing…') : job?.status === 'error' ? t('Try again') : t('Install dictation') }}
      </UiButton>
      <slot name="actions" :installing="installing" />
    </div>
    <JobLog :job="job" />
  </div>
</template>

<style scoped>
.dictation-setup {
  display: grid;
  gap: var(--space-3);
}
.dictation-setup p,
.requirements {
  margin: 0;
  line-height: 1.55;
  color: var(--text-3);
}
.requirements {
  padding-inline-start: var(--space-5);
}
.actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--space-2);
}
.success {
  color: var(--color-success-ink);
}
.warning {
  color: var(--color-warning-ink);
}
</style>
