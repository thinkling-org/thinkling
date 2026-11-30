<script setup lang="ts">
import { t } from '../lib/i18n.ts'
import { computed, onMounted, shallowRef, watch } from 'vue'
import { useRoute } from 'vue-router'
import { useApp } from '../stores/app.ts'
import { DEFAULT_SANDBOX_LANGUAGE, getSandboxStarter, hasSandboxStarter, sandboxPractice } from '../lib/sandbox-starters.ts'
import { sandboxEnvironment } from '../lib/plan-domains.ts'
import AppShell from '../components/AppShell.vue'
import SandboxIDE from '../components/SandboxIDE.vue'
import ExerciseDatasets from '../components/exercises/ExerciseDatasets.vue'
import { UiButton, UiCard, UiChoiceGroup } from '../components/ui/index.ts'

const app = useApp()
const route = useRoute()

const langs = computed(() => Object.entries(app.docker?.envs || {}).filter(([id]) => hasSandboxStarter(id)))
const planLanguage = sandboxEnvironment(app.plan)
const lang = shallowRef(hasSandboxStarter(planLanguage) ? planLanguage : DEFAULT_SANDBOX_LANGUAGE)
const starter = computed(() => getSandboxStarter(lang.value))
const practice = computed(() => sandboxPractice(lang.value))

watch(() => route.query.language, (language) => {
  if (typeof language === 'string' && hasSandboxStarter(language)) lang.value = language
}, { immediate: true })

onMounted(() => {
  if (!app.docker) app.refreshStatus()
})
</script>

<template>
  <AppShell>
    <div class="pg">
      <div class="pg-head">
        <h1>{{ t('Sandbox') }}</h1>
        <UiChoiceGroup
          v-model="lang"
          class="seg"
          :options="langs.map(([value, label]) => ({ value, label }))"
          :label="t('Language')"
        />
      </div>
      <UiCard v-if="practice" class="practice">
        <div>
          <h2>{{ practice.title }}</h2>
          <p>{{ practice.description }}</p>
        </div>
        <ExerciseDatasets :files="starter.files" />
      </UiCard>
      <UiCard v-if="app.docker && !app.docker.available" class="off">
        <strong>{{ t('Docker isn\'t running.') }}</strong> {{ t('Start Docker Desktop and click') }}
        <UiButton variant="link" @click="app.refreshStatus()">{{ t('check again') }}</UiButton>.
      </UiCard>
      <SandboxIDE
        v-else-if="app.docker"
        :key="lang"
        class="ide"
        :ws-id="`play-${lang}`"
        :language="lang"
        :seed-files="starter.files"
        :test-command="starter.run"
        :main-file="starter.mainFile"
        :run-label="t('Run')"
      />
    </div>
  </AppShell>
</template>

<style scoped>
.pg {
  display: flex;
  flex-direction: column;
  gap: 14px;
  padding: 20px 28px 24px;
  height: calc(100vh - 72px);
  min-height: 560px;
}
.practice {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(260px, 340px);
  align-items: center;
  gap: var(--space-4);
  padding: var(--space-4);
}
.practice h2 { margin: 0 0 var(--space-1); font-size: var(--text-lg); }
.practice p { margin: 0; color: var(--text-2); }
.pg-head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  align-content: flex-start;
  gap: 16px;
}
h1 {
  font-size: 26px;
}
.seg {
  align-items: center;
  gap: 6px;
}
.seg :deep(.chip) {
  padding: 6px 12px;
  font-size: 13px;
}
.ide {
  min-height: 0;
  flex: 1;
}
.off {
  padding: 20px;
}
@media (max-width: 860px) {
  .pg {
    padding: 14px;
    height: auto;
  }
  .ide {
    flex: none;
    height: 80vh;
  }
  .practice { grid-template-columns: minmax(0, 1fr); }
}
</style>
