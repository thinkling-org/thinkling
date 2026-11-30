<script setup lang="ts">
import { t } from '../lib/i18n.ts'
import { computed, shallowRef } from 'vue'
import { useRouter } from 'vue-router'
import { useApp } from '../stores/app.ts'
import { getAiProvider } from '../lib/ai-providers.ts'
import { DAILY_MINUTE_OPTIONS, LEARNING_STYLES, LEARNING_TEMPLATES, hasPlaceholders } from '../lib/learning-profile.ts'
import { activeItems, applyOverrides, emptyOverrides } from '../lib/plan-brief.ts'
import { MIN_DESCRIPTION, usePlanUnderstanding } from '../composables/usePlanUnderstanding.ts'
import Logo from '../components/Logo.vue'
import Icon from '../components/Icon.vue'
import ProviderPill from '../components/ProviderPill.vue'
import { UiButton, UiChip, UiChoiceGroup, UiInput, UiSpinner } from '../components/ui/index.ts'
import PlanBriefPanel from '../components/plan/PlanBriefPanel.vue'

const app = useApp()
const router = useRouter()

const MAX = 2000
const description = shallowRef(app.profile?.description || '')
const minutes = shallowRef(app.profile?.minutesPerDay || 30)
const style = shallowRef(app.profile?.style || 'code')
const overrides = shallowRef(emptyOverrides())
const template = shallowRef<number | null>(null)

const available = computed(() => app.activeProvider?.available)
const generating = computed(() => app.gen.status === 'running')
const text = computed(() => description.value.trim())

const understanding = usePlanUnderstanding(() => ({ description: description.value, minutesPerDay: minutes.value, style: style.value }))
const { status, result, error, stale } = understanding
const checking = computed(() => status.value === 'running')
const current = computed(() => !!result.value && !stale.value)
const brief = computed(() => (result.value ? applyOverrides(result.value, overrides.value) : null))
const confirmed = computed(() => current.value && !!result.value?.ready && !!brief.value
  && (!!brief.value.goal || activeItems(brief.value).length > 0))
const unfilled = computed(() => hasPlaceholders(description.value))
const providerName = computed(() => getAiProvider(app.settings.provider).name)
const descriptionReady = computed(() => text.value.length >= MIN_DESCRIPTION)
const canGenerate = computed(() => descriptionReady.value && !generating.value && available.value !== false)
const canCheck = computed(() => understanding.canCheck.value && canGenerate.value)
const showFallback = computed(() => !checking.value && (status.value === 'error' || (current.value && !confirmed.value)))

/** The panel's one button: check the description, or generate once the reading is current and ready. */
const action = computed(() => {
  if (checking.value) return { kind: 'busy', label: t('Reading your description…'), enabled: false }
  if (confirmed.value) return { kind: 'generate', label: t('Generate plan'), enabled: canGenerate.value }
  if (current.value) return { kind: 'generate', label: t('Generate plan'), enabled: false }
  if (status.value === 'error') return { kind: 'check', label: t('Try again'), enabled: canCheck.value }
  // Reading the description is the step to the next stage, not a separate check.
  return { kind: 'next', label: t('Continue'), enabled: canCheck.value }
})

const hint = computed(() => {
  if (!text.value) return t('Your goal, technologies, what you know and what you don\'t')
  if (unfilled.value) return t('Fill in the parts in [brackets]')
  return text.value.length < 120 ? t('Add what you work with and what you find hardest') : t('More detail helps build a better plan')
})
function useTemplate(index: number) {
  description.value = t(LEARNING_TEMPLATES[index].text)
  template.value = index
  overrides.value = emptyOverrides()
}
function onInput() {
  template.value = null
}

function generate(withBrief = true) {
  if (!canGenerate.value) return
  app.generatePlan({
    description: text.value,
    minutesPerDay: minutes.value,
    style: style.value,
    ...(withBrief && confirmed.value && { brief: brief.value }),
  })
  router.push('/plan')
}
function primary() {
  if (!action.value.enabled) return
  if (action.value.kind === 'generate') generate()
  else understanding.analyze()
}
</script>

<template>
  <div class="page">
    <header class="head">
      <Logo />
      <div class="head-end">
        <RouterLink v-if="app.plan" to="/path" class="my-plan">{{ t('My plan') }}</RouterLink>
        <ProviderPill />
      </div>
    </header>

    <main class="layout">
      <section class="col">
        <div class="intro">
          <span class="kicker">{{ t('New plan') }}</span>
          <h1>{{ t('What do you want to learn?') }}</h1>
          <p class="lead">{{ t('Describe it in your own words, as you would to a teammate. On the right you will see how I understand it.') }}</p>
        </div>

        <div class="group">
          <div class="box" :class="{ empty: !text }">
            <UiInput
              v-model="description"
              multiline
              class="description"
              :aria-label="t('Description of what you want to learn')"
              :maxlength="MAX"
              :placeholder="t('e.g. I work with Vue. I have an interview in two weeks and want to review the event loop and closures…')"
              @input="onInput"
              @keydown.ctrl.enter="primary"
            />
            <div class="box-foot">
              <span>{{ hint }}</span>
              <span class="count">{{ description.length }} / {{ MAX }}</span>
            </div>
          </div>
          <div class="templates">
            <span class="templates-label">{{ t('Not sure how to start?') }}</span>
            <UiChip
              v-for="(preset, index) in LEARNING_TEMPLATES"
              :key="preset.label"
              class="tpl"
              :pressed="template === index"
              @click="useTemplate(index)"
            >{{ t(preset.label) }}</UiChip>
          </div>
        </div>

        <div class="grid2">
          <div class="group">
            <span id="lbl-min" class="small-label">{{ t('How much time a day') }}</span>
            <UiChoiceGroup
              v-model="minutes"
              class="seg"
              :options="DAILY_MINUTE_OPTIONS.map((m) => ({ value: m, label: `${m === 60 ? '60+' : m} min` }))"
              labelledby="lbl-min"
            />
          </div>
          <div class="group">
            <span id="lbl-style" class="small-label">{{ t('How you prefer to learn') }}</span>
            <UiChoiceGroup
              v-model="style"
              class="seg"
              :options="LEARNING_STYLES.map((s) => ({ value: s.id, label: t(s.label) }))"
              labelledby="lbl-style"
            />
          </div>
        </div>

        <p v-if="app.plan" class="note">
          <Icon name="info" :size="18" :stroke="2.4" class="note-icon" />
          <span>
            {{ t('You already have the plan “{0}”. A new plan replaces it and keeps your XP, streak and flashcards.', [app.plan.title]) }}
            <RouterLink to="/path">{{ t('Back to the learning path') }}</RouterLink>
          </span>
        </p>
      </section>

      <PlanBriefPanel
        v-model:overrides="overrides"
        :brief="brief"
        :result="result"
        :status="status"
        :error="error"
        :stale="stale"
        :confirmed="confirmed"
        :description="text"
        :minutes="minutes"
      >
        <template #actions>
          <UiButton class="cta" variant="primary" size="lg" block :disabled="!action.enabled" @click="primary">
            <UiSpinner v-if="action.kind === 'busy'" size="sm" />
            <Icon v-else-if="action.kind === 'generate'" name="sparkle" :size="20" :stroke="2.4" />
            <Icon v-else-if="action.kind === 'check'" name="refresh" :size="20" :stroke="2.4" />
            {{ action.label }}
            <Icon v-if="action.kind === 'next'" name="arrow-right" :size="20" :stroke="2.6" />
          </UiButton>
          <p v-if="action.kind === 'next' || action.kind === 'busy'" class="next-step">{{ t('Next step: I will show how I understand your description. Then you generate the plan.') }}</p>
          <UiButton v-if="showFallback" variant="link" class="skip-check" :disabled="!canGenerate" @click="generate(false)">
            {{ t('Generate without checking') }}
          </UiButton>
          <span v-if="available === false" class="cli-hint">
            {{ t('CLI not found') }} {{ providerName }}.
            <RouterLink to="/settings">{{ t('Set it up in Settings') }}</RouterLink>.
          </span>
        </template>
      </PlanBriefPanel>
    </main>
  </div>
</template>

<style scoped>
.page {
  min-height: 100vh;
  display: flex;
  flex-direction: column;
}
.head {
  display: flex;
  flex-wrap: wrap;
  gap: 16px;
  align-items: center;
  justify-content: space-between;
  padding: 20px 32px;
  border-bottom: 2px solid var(--divider);
}
.head-end {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 12px;
}
.my-plan {
  padding: 8px 14px;
  border: 2px solid var(--border);
  border-radius: var(--radius-pill);
  color: var(--text-3);
  font-size: 14px;
  font-weight: 800;
  text-decoration: none;
}
.my-plan:hover {
  color: var(--text);
}
.layout {
  flex: 1;
  width: 100%;
  max-width: 1440px;
  margin: 0 auto;
  box-sizing: border-box;
  display: grid;
  grid-template-columns: minmax(0, 1fr) 440px;
  align-items: start;
  gap: 48px;
  padding: 36px 56px 32px;
}
.col {
  display: flex;
  flex-direction: column;
  gap: 22px;
  min-width: 0;
}
.intro {
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.kicker {
  font-size: 12px;
  font-weight: 900;
  letter-spacing: 0.1em;
  text-transform: uppercase;
  color: var(--color-link);
}
h1 {
  margin: 0;
  font-size: clamp(30px, 4vw, 40px);
  font-weight: 900;
  line-height: 1.1;
  letter-spacing: -0.01em;
}
.lead {
  margin: 0;
  font-size: 17px;
  font-weight: 600;
  line-height: 1.5;
  color: var(--text-3);
}
.group {
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.box {
  background: var(--surface);
  border: 2px solid var(--color-accent);
  border-bottom-width: var(--edge);
  border-radius: var(--radius-3xl);
  transition: border-color 0.2s;
}
.box:focus-within {
  outline: 2px solid var(--color-accent);
  outline-offset: 3px;
}
.box.empty {
  border-color: var(--border);
}
.description {
  display: block;
  width: 100%;
  height: 250px;
  box-sizing: border-box;
  resize: none;
  background: transparent;
  border: none;
  outline: none;
  color: var(--text);
  font: inherit;
  font-size: 17px;
  font-weight: 600;
  line-height: 1.6;
  padding: 18px 20px 6px;
}
.description::placeholder {
  color: var(--muted);
}
.box-foot {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 10px 16px 12px;
  font-size: 13px;
  font-weight: 700;
  color: var(--muted);
}
.count {
  font-family: var(--mono);
  font-size: 12px;
  font-weight: 500;
}
.templates {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
}
.templates-label {
  margin-right: 4px;
  font-size: 13px;
  font-weight: 800;
  color: var(--muted);
}
.tpl {
  min-height: 34px;
  padding: 6px 13px;
  border: 2px dashed var(--border);
  border-radius: var(--radius-pill);
  background: transparent;
  color: var(--text-3);
  font: inherit;
  font-size: 13px;
  font-weight: 800;
  cursor: pointer;
}
.tpl:hover {
  color: var(--text);
}
.tpl[aria-pressed='true'] {
  border-color: var(--color-accent);
  background: var(--color-accent-soft);
  color: var(--color-accent-ink);
}
.grid2 {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 22px;
}
.small-label {
  font-size: 11px;
  font-weight: 900;
  letter-spacing: 0.1em;
  text-transform: uppercase;
  color: var(--muted);
}
.seg {
  flex-wrap: wrap;
}
.note {
  margin: auto 0 0;
  display: flex;
  align-items: flex-start;
  gap: 10px;
  padding-top: 16px;
  border-top: 2px solid var(--divider);
  color: var(--muted);
  font-size: 14px;
  font-weight: 700;
}
.note-icon {
  flex: none;
  color: var(--color-link);
}
.note a {
  margin-left: 4px;
}

.cta {
  padding: 16px;
  border-radius: var(--radius-2xl);
  font-size: 16px;
  font-weight: 900;
  letter-spacing: 0.06em;
  text-transform: uppercase;
}
.cta:disabled {
  background: var(--divider);
  border-color: var(--divider);
  color: var(--muted);
  opacity: 1;
  filter: none;
}
.skip-check {
  align-self: center;
}
.next-step {
  margin: 0;
  font-size: 13px;
  font-weight: 700;
  color: var(--muted);
  text-align: center;
  line-height: 1.4;
}
.cli-hint {
  font-size: 14px;
  font-weight: 600;
  color: var(--muted);
}
@media (max-width: 1100px) {
  .layout {
    grid-template-columns: minmax(0, 1fr);
    gap: 28px;
    padding: 28px 24px;
  }
  .note {
    margin-top: 0;
  }
}
@media (max-width: 700px) {
  .grid2 {
    grid-template-columns: 1fr;
  }
  .head {
    padding: 14px 16px;
  }
}
</style>
