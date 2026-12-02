<script setup lang="ts">
import { t, uiLocale } from '../lib/i18n.ts'
import { computed, ref } from 'vue'
import { useRouter } from 'vue-router'
import { useApp } from '../stores/app.ts'
import { LESSON_KINDS } from '../lib/lesson-kinds.ts'
import { describePlanProgress, summarizeModule } from '../lib/plan-overview.ts'
import type { PlanPreview } from '../domain.ts'
import Logo from '../components/Logo.vue'
import Gem from '../components/Gem.vue'
import Icon from '../components/Icon.vue'
import ProviderPill from '../components/ProviderPill.vue'
import { UiButton, UiProgress, UiSpinner, UiTag } from '../components/ui/index.ts'

const app = useApp()
const router = useRouter()

const running = computed(() => app.gen.status === 'running')
const failed = computed(() => app.gen.status === 'error')
const view = computed<PlanPreview>(() => (running.value ? app.gen.partial : app.plan) || {})
const modules = computed(() => (view.value.modules || []).filter((m) => m && m.title))
const lessonCount = computed(() => modules.value.reduce((a, m) => a + (m.lessons?.length || 0), 0))
const isFirstPlan = computed(() => !app.plan)
const steps = computed(() => describePlanProgress(app.gen))

const expanded = ref(new Set())
function toggle(i) {
  const s = new Set(expanded.value)
  s.has(i) ? s.delete(i) : s.add(i)
  expanded.value = s
}

const feedback = ref('')
async function refine() {
  const f = feedback.value.trim()
  if (!f || running.value) return
  feedback.value = ''
  await app.refinePlan(f)
}

function retry() {
  if (app.gen.mode === 'refinePlan' || !app.profile) {
    app.gen.status = app.plan ? 'done' : 'idle'
    if (!app.plan) router.push('/start')
    return
  }
  app.generatePlan(app.profile)
}

function go() {
  void app.preparePlanEnvironment()
  app.prefetchNext()
  router.push('/path')
}

const secs = computed(() => Math.round((app.gen.elapsed || 0) / 1000))
</script>

<template>
  <div class="page">
    <header class="head">
      <Logo />
      <ProviderPill :busy="running" :label="running ? t('{0} is generating…', [app.settings.provider === 'codex' ? 'Codex' : 'Claude']) : ''">
        <span v-if="running" class="tok">{{ t('{0} chars · {1} s', [app.gen.chars.toLocaleString(uiLocale()), secs]) }}</span>
      </ProviderPill>
    </header>

    <main class="wrap">
      <section class="left">
        <template v-if="running || (isFirstPlan && !failed)">
          <div class="progress">
            <UiProgress :value="running ? 50 + Math.min(45, modules.length * 8) : 100" :max="100" />
            <span class="label">{{ t('Step 2 of 2') }}</span>
          </div>
          <h1>{{ app.gen.mode === 'refinePlan' ? t('Revising your plan') : t('Building your study plan') }}</h1>
          <div class="steps">
            <div
              v-for="s in steps"
              :key="s.title"
              class="step"
              :class="[s.state, s.state === 'todo' ? 'card-dashed' : 'card']"
            >
              <span v-if="s.state === 'done'" class="ok"><Icon name="check" :size="16" :stroke="3.5" /></span>
              <UiSpinner v-else-if="s.state === 'active'" />
              <span v-else class="todo-dot" />
              <div>
                <div class="st">{{ s.title }}</div>
                <div class="ss">{{ s.sub }}</div>
              </div>
            </div>
          </div>
        </template>

        <template v-else-if="app.plan">
          <span class="label" style="color: var(--mint-link)">{{ t('Your level') }}</span>
          <h1>{{ app.plan.level }}</h1>
          <p class="sum">{{ app.plan.levelSummary }}</p>
          <div class="card meta">
            <span class="label">{{ t('Goal') }}</span>
            <p>{{ app.plan.goal }}</p>
            <span class="label">{{ t('Weak points') }}</span>
            <div class="tags">
              <UiTag v-for="w in app.weakSpots" :key="w" tone="red">{{ w }}</UiTag>
              <span v-if="!app.weakSpots.length" class="muted">{{ t('None — good work!') }}</span>
            </div>
          </div>
        </template>

        <div v-if="failed" class="card err">
          <strong>{{ app.gen.mode === 'refinePlan' ? t('Couldn\'t revise the plan') : t('Couldn\'t generate the plan') }}</strong>
          <p>{{ app.gen.error }}</p>
          <div class="row">
            <UiButton variant="primary" size="sm" @click="retry">{{ app.gen.mode === 'refinePlan' ? 'OK' : t('Try again') }}</UiButton>
            <UiButton size="sm" to="/settings">{{ t('Settings') }}</UiButton>
          </div>
        </div>

        <form v-if="app.plan || running" class="refine" @submit.prevent="refine">
          <label for="refine" class="label">{{ t('Revise plan') }}</label>
          <div class="refine-box">
            <input id="refine" v-model="feedback" :disabled="running" :placeholder="t('e.g. more async, less theory, add tests')" autocomplete="off" />
            <button type="submit" :aria-label="t('Submit revision')" :disabled="running || !feedback.trim()">
              <Icon name="send" :size="18" :stroke="2.4" />
            </button>
          </div>
        </form>
      </section>

      <section class="right">
        <div class="card hero">
          <div class="hero-t">
            <span class="label" style="color: var(--mint-link)">{{ t('Your plan') }}</span>
            <span class="title">{{ view.title || (running ? t('Generating…') : '—') }}</span>
            <span v-if="view.summary" class="hero-sum">{{ view.summary }}</span>
          </div>
          <div class="kpis">
            <div><div class="k">{{ view.durationWeeks ? t('{0} wk', [view.durationWeeks]) : '–' }}</div><div class="label">{{ t('Duration') }}</div></div>
            <div><div class="k">{{ modules.length || '–' }}</div><div class="label">{{ t('Modules') }}</div></div>
            <div><div class="k">{{ lessonCount || '–' }}</div><div class="label">{{ t('Lessons') }}</div></div>
          </div>
        </div>

        <div class="mods">
          <div v-for="(m, i) in modules" :key="i" class="card mod" :class="{ open: expanded.has(i) }">
            <button class="mod-head" :aria-expanded="expanded.has(i)" @click="toggle(i)">
              <Gem :index="i" :size="44" />
              <div class="mod-t">
                <span class="label sm">{{ m.week ? t('Module {0} · Week {1}', [i + 1, m.week]) : t('Module {0}', [i + 1]) }}</span>
                <span class="mt">{{ m.title }}</span>
                <span class="ms">{{ summarizeModule(m) }}</span>
              </div>
              <span v-if="!running && m.lessons" class="mod-prog">
                {{ m.lessons.filter((l) => l.status === 'done').length }}/{{ m.lessons.length }}
              </span>
            </button>
            <div v-if="expanded.has(i)" class="lessons">
              <p v-if="m.description" class="mdesc">{{ m.description }}</p>
              <div v-for="(l, li) in m.lessons || []" :key="li" class="lesson" :class="l.status">
                <span class="li-ic"><Icon :name="LESSON_KINDS[l.kind]?.icon || 'mixed'" :size="16" /></span>
                <div>
                  <div class="lt">{{ l.title }}</div>
                  <div class="lf">{{ l.focus }}</div>
                </div>
                <UiButton
                  v-if="l.status === 'done' || l.status === 'current'"
                  size="sm"
                  :to="`/lesson/${l.id}`"
                  @click="l.status === 'current' && app.preparePlanEnvironment()"
                >
                  {{ l.status === 'done' ? t('Review') : t('Start') }}
                </UiButton>
              </div>
            </div>
          </div>
          <div v-if="running" class="card-dashed mod skeleton">
            <div class="sk-gem" />
            <div class="sk-lines"><div style="width: 40%" /><div style="width: 75%; height: 14px" /><div style="width: 55%" /></div>
          </div>
        </div>

        <div class="actions">
          <UiButton to="/start">{{ app.plan ? t('New plan') : t('Go back') }}</UiButton>
          <UiButton v-if="app.plan" variant="primary" size="lg" :disabled="running" @click="go">
            {{ app.doneCount ? t('Go to the learning path') : t('Get started') }}
          </UiButton>
        </div>
      </section>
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
.tok {
  color: var(--muted);
  font-family: var(--mono);
  font-weight: 500;
  font-size: 13px;
}
.wrap {
  flex: 1;
  display: flex;
  flex-wrap: wrap;
  gap: 32px;
  padding: 40px 32px;
  max-width: 1280px;
  width: 100%;
  margin: 0 auto;
}
.left {
  flex: 1 1 320px;
  max-width: 380px;
  display: flex;
  flex-direction: column;
  gap: 20px;
}
.right {
  flex: 999 1 560px;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 20px;
}
.progress {
  display: flex;
  align-items: center;
  gap: 12px;
}
.progress .bar {
  height: 14px;
}
h1 {
  font-size: 36px;
  line-height: 1.1;
  letter-spacing: -0.02em;
}
.sum {
  margin: 0;
  color: var(--text-3);
  font-size: 16px;
  line-height: 1.5;
  font-weight: 600;
}
.steps {
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.step {
  display: flex;
  gap: 14px;
  align-items: flex-start;
  padding: 14px 16px;
  border-radius: 16px;
}
.step.active {
  border-color: var(--mint);
}
.ok {
  flex: none;
  width: 28px;
  height: 28px;
  border-radius: 50%;
  background: var(--green);
  color: var(--green-ink);
  display: grid;
  place-items: center;
}
.step .spinner {
  width: 28px;
  height: 28px;
}
.todo-dot {
  flex: none;
  width: 28px;
  height: 28px;
  border-radius: 50%;
  border: 3px solid var(--border);
}
.st {
  font-weight: 800;
  font-size: 16px;
}
.step.todo .st {
  color: var(--muted);
}
.ss {
  font-size: 14px;
  color: var(--muted);
  font-weight: 600;
  overflow-wrap: anywhere;
  display: -webkit-box;
  -webkit-line-clamp: 3;
  -webkit-box-orient: vertical;
  overflow: hidden;
}
.step.active .ss {
  color: var(--mint-link);
  font-weight: 700;
}
.meta {
  padding: 16px;
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.meta p {
  margin: 0 0 8px;
  font-weight: 600;
  color: var(--text-2);
  line-height: 1.5;
}
.tags {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}
.err {
  padding: 16px;
  border-color: var(--red-border);
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.err strong {
  color: var(--red-light);
}
.err p {
  margin: 0;
  color: var(--text-3);
  font-family: var(--mono);
  font-size: 13px;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}
.row {
  display: flex;
  gap: 8px;
}
.refine {
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.refine-box {
  display: flex;
  gap: 8px;
  background: var(--surface);
  border: 2px solid var(--border);
  border-radius: 14px;
  padding: 6px 6px 6px 14px;
  align-items: center;
}
.refine-box:focus-within {
  border-color: var(--mint);
}
.refine-box input {
  flex: 1;
  min-width: 0;
  background: transparent;
  border: none;
  font-size: 15px;
  font-weight: 600;
  outline: none;
}
.refine-box button {
  width: 40px;
  height: 40px;
  border: none;
  border-radius: 10px;
  background: var(--border);
  display: grid;
  place-items: center;
  cursor: pointer;
}
.refine-box button:not(:disabled):hover {
  background: var(--mint);
  color: var(--color-on-accent);
}
.refine-box button:disabled {
  opacity: 0.5;
  cursor: default;
}
.hero {
  padding: 24px;
  display: flex;
  flex-wrap: wrap;
  gap: 20px;
  align-items: center;
  justify-content: space-between;
}
.hero-t {
  display: flex;
  flex-direction: column;
  gap: 6px;
  min-width: 0;
  flex: 1 1 300px;
}
.title {
  font-size: 26px;
  font-weight: 900;
}
.hero-sum {
  color: var(--text-3);
  font-weight: 600;
  line-height: 1.5;
}
.kpis {
  display: flex;
  gap: 24px;
  flex-wrap: wrap;
}
.k {
  font-size: 24px;
  font-weight: 900;
}
.mods {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 14px;
  align-items: start;
}
.mod {
  padding: 0;
  overflow: hidden;
}
.mod.open {
  grid-column: 1 / -1;
}
.mod-head {
  width: 100%;
  display: flex;
  gap: 14px;
  padding: 18px;
  background: none;
  border: none;
  text-align: left;
  cursor: pointer;
  align-items: flex-start;
}
.mod-t {
  display: flex;
  flex-direction: column;
  gap: 6px;
  min-width: 0;
  flex: 1;
}
.label.sm {
  font-size: 12px;
}
.mt {
  font-size: 18px;
  font-weight: 800;
}
.ms {
  font-size: 14px;
  color: var(--muted);
  font-weight: 600;
}
.mod-prog {
  font-weight: 900;
  color: var(--muted);
  font-size: 14px;
}
.lessons {
  border-top: 2px solid var(--divider);
  padding: 12px 18px 18px;
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.mdesc {
  margin: 0 0 6px;
  color: var(--text-3);
  font-weight: 600;
  line-height: 1.5;
}
.lesson {
  display: flex;
  gap: 12px;
  align-items: center;
  padding: 8px 0;
}
.lesson > div {
  flex: 1;
  min-width: 0;
}
.li-ic {
  width: 32px;
  height: 32px;
  border-radius: 50%;
  background: var(--border);
  display: grid;
  place-items: center;
  color: var(--muted);
  flex: none;
}
.lesson.done .li-ic {
  background: var(--green);
  color: var(--green-ink);
}
.lesson.current .li-ic {
  background: var(--mint);
  color: var(--color-on-accent);
}
.lt {
  font-weight: 800;
}
.lf {
  font-size: 13px;
  color: var(--muted);
  font-weight: 600;
}
.skeleton {
  display: flex;
  gap: 14px;
  padding: 18px;
  animation: dl-pulse 1.6s ease-in-out infinite;
}
.sk-gem {
  flex: none;
  width: 44px;
  height: 44px;
  border-radius: 12px;
  background: var(--border);
}
.sk-lines {
  flex: 1;
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding-top: 4px;
}
.sk-lines div {
  height: 10px;
  background: var(--border);
  border-radius: 6px;
}
.actions {
  display: flex;
  flex-wrap: wrap;
  gap: 12px;
  justify-content: flex-end;
  padding-top: 8px;
}
@media (max-width: 760px) {
  .mods {
    grid-template-columns: 1fr;
  }
  .wrap {
    padding: 24px 16px;
  }
  .head {
    padding: 14px 16px;
  }
  .left {
    max-width: none;
  }
}
</style>
