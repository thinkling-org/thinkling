<script setup lang="ts">
import { t } from '../../lib/i18n.ts'
import { computed } from 'vue'
import type { LessonGeneration } from '../../domain.ts'
import Gem from '../Gem.vue'
import { UiButton, UiCard, UiProgress } from '../ui/index.ts'

const { loading, title, providerName, generation, moduleIndex = 0, error } = defineProps<{
  loading: boolean
  title?: string
  providerName: string
  generation?: LessonGeneration
  moduleIndex?: number
  error?: string
}>()
const emit = defineEmits<{ retry: [] }>()

const tips = [
  t('After the example, try it yourself with a hint and no grade.'),
  t('The next lesson prepares in the background while you work.'),
  t('Mistakes become flashcards for later review.'),
  t('Enter checks the answer or continues. Keys 1–4 select an answer.'),
]
const tip = tips[Math.floor(Math.random() * tips.length)]
const heading = computed(() => t('{0} is preparing your lesson', [providerName]))
const status = computed(() => {
  switch (generation?.stage) {
    case 'building': return t('Preparing the environment…')
    case 'generating': return generation.elapsed >= 30_000
      ? t('Still generating the lesson. This can take a few minutes.')
      : t('Generating lesson content…')
    case 'preparing': return t('Preparing the exercises…')
    case 'validating': return t('Running tests against the reference solution…')
    case 'fixing': return t('A test failed. {0} is fixing the exercise…', [providerName])
    default: return t('Checking the lesson environment…')
  }
})
</script>

<template>
  <main class="preparation">
    <UiCard v-if="loading" class="status-card">
      <Gem :index="moduleIndex" :size="72" glow />
      <h1>{{ heading }}</h1>
      <p v-if="title" class="lesson-title">{{ title }}</p>
      <div class="generation">
        <UiProgress class="generation-progress" :label="heading" />
        <div role="status">
          <strong>{{ status }}</strong>
          <code v-if="generation?.stage === 'building' && generation.stageMsg">{{ generation.stageMsg }}</code>
        </div>
      </div>
      <p class="tip">{{ tip }}</p>
    </UiCard>
    <UiCard v-else class="status-card">
      <h1>{{ t('Couldn\'t prepare the lesson') }}</h1>
      <p class="error" role="alert">{{ error }}</p>
      <div class="actions">
        <UiButton to="/path">{{ t('Go back') }}</UiButton>
        <UiButton variant="primary" @click="emit('retry')">{{ t('Try again') }}</UiButton>
      </div>
    </UiCard>
  </main>
</template>

<style scoped>
.preparation {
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
.lesson-title,
.tip {
  margin: 0;
  color: var(--text-3);
  line-height: 1.55;
}
.generation {
  display: grid;
  gap: var(--space-3);
  width: 100%;
  padding: var(--space-4);
  border: 1px solid var(--border);
  border-radius: var(--radius-lg);
  background: var(--bg-deep);
  line-height: 1.4;
}
.generation-progress {
  height: 8px;
}
.generation code {
  display: block;
  margin-top: var(--space-1);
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
</style>
