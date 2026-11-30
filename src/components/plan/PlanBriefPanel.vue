<script setup lang="ts">
import { computed, useId } from 'vue'
import type { BriefItem, BriefStatus, PlanBrief, PlanUnderstanding } from '../../domain.ts'
import { MIN_DESCRIPTION, type UnderstandingStatus } from '../../composables/usePlanUnderstanding.ts'
import { DEADLINE_WEEKS, estimatePlan, itemKey, nextStatus, toggleFormat, type BriefOverrides } from '../../lib/plan-brief.ts'
import { t } from '../../lib/i18n.ts'
import { UiButton, UiChip, UiChoiceGroup } from '../ui/index.ts'

const props = defineProps<{
  brief: PlanBrief | null
  result: PlanUnderstanding | null
  status: UnderstandingStatus
  error: string
  stale: boolean
  confirmed: boolean
  description: string
  minutes: number
}>()
const overrides = defineModel<BriefOverrides>('overrides', { required: true })
const maskId = useId()

const STATUS_LABEL: Record<BriefStatus, string> = { refresh: 'review', basics: 'from basics', skip: 'skip' }
const DEADLINE_LABEL = { 1: 'In a week', 2: 'In 2 weeks', 4: 'In a month', 0: "I don't know" }
const deadlineOptions = computed(() => DEADLINE_WEEKS.map((value) => ({ value, label: t(DEADLINE_LABEL[value]) })))
const checking = computed(() => props.status === 'running')
const askDeadline = computed(() => !!props.result?.askDeadline && overrides.value.deadlineWeeks === undefined)
const estimate = computed(() => props.brief && props.confirmed ? estimatePlan(props.brief, props.minutes) : null)
const lingSays = computed(() => {
  if (checking.value) return t('Reading your description…')
  if (!props.description) return t('Start writing, then let me check it.')
  if (props.stale) return t('The description changed. Click Continue and I will read it again.')
  if (!props.result) return props.description.length >= MIN_DESCRIPTION ? t('Ready when you are. I will show how I understand it.') : t('Write a few more words, then click Continue.')
  if (!props.confirmed) return t('I need a few more specifics.')
  if (estimate.value?.shortened) return t('With this deadline I will make a shorter version.')
  return t('Correct me if something is off.')
})

function cycle(kind: 'technology' | 'topic', item: BriefItem) {
  const key = itemKey(kind, item.name)
  overrides.value = { ...overrides.value, items: { ...overrides.value.items, [key]: nextStatus(item.status) } }
}

function setDeadline(weeks: number | undefined) {
  overrides.value = { ...overrides.value, deadlineWeeks: weeks }
}
</script>

<template>
  <aside class="reading" :aria-label="t('This is how I understand it')" :aria-busy="checking">
    <div class="reading-head">
      <svg class="ling" aria-hidden="true" width="46" height="46" viewBox="0 0 120 120">
        <defs>
          <mask :id="maskId" maskUnits="userSpaceOnUse" x="0" y="0" width="120" height="120">
            <rect width="120" height="120" fill="#000" />
            <polygon points="60,14 100,37 100,83 60,106 20,83 20,37" fill="#fff" stroke="#fff" stroke-width="12" stroke-linejoin="round" />
          </mask>
        </defs>
        <g :mask="`url(#${maskId})`">
          <polygon points="60,4 110,32 60,60 10,32" fill="#7EE8D4" />
          <polygon points="10,32 60,60 60,116 10,88" fill="#19C2A4" />
          <polygon points="60,60 110,32 110,88 60,116" fill="#0E8F79" />
        </g>
        <rect x="43" y="62" width="10" height="18" rx="5" fill="#15181B" />
        <rect x="67" y="62" width="10" height="18" rx="5" fill="#15181B" />
      </svg>
      <div class="reading-title">
        <strong>{{ t('This is how I understand it') }}</strong>
        <span aria-live="polite">{{ lingSays }}</span>
      </div>
    </div>

    <div v-if="status === 'error'" class="problem" role="alert">{{ t('Couldn\'t check the description: {0}', [error]) }}</div>

    <div v-if="result && brief" class="reading-body" :class="{ updating: stale || checking }">
      <div class="pair">
        <div class="r-field">
          <span class="small-label">{{ t('Level') }}</span>
          <span class="value" :class="{ unknown: !brief.level }">{{ brief.level || t('not sure yet') }}</span>
        </div>
        <div class="r-field">
          <span class="small-label">{{ t('Goal') }}</span>
          <span class="value" :class="{ unknown: !brief.goal }">{{ brief.goal || t('not sure yet') }}</span>
        </div>
      </div>

      <div class="r-field">
        <span class="small-label">{{ t('Technologies') }}</span>
        <div v-if="brief.technologies.length" class="pills">
          <UiChip
            v-for="item in brief.technologies"
            :key="item.name"
            class="pill"
            :class="item.status"
            :aria-label="t('{0}: {1}. Click to change.', [item.name, t(STATUS_LABEL[item.status])])"
            @click="cycle('technology', item)"
          >{{ item.name }}<span class="tag">{{ t(STATUS_LABEL[item.status]) }}</span></UiChip>
        </div>
        <span v-else class="empty-note">{{ t('Name the technologies you work with, so the examples come from your world.') }}</span>
      </div>

      <div class="r-field">
        <span class="small-label">{{ t('Topics · click to change') }}</span>
        <div v-if="brief.topics.length" class="pills">
          <UiChip
            v-for="item in brief.topics"
            :key="item.name"
            class="pill"
            :class="item.status"
            :aria-label="t('{0}: {1}. Click to change.', [item.name, t(STATUS_LABEL[item.status])])"
            @click="cycle('topic', item)"
          >{{ item.name }}<span class="tag">{{ t(STATUS_LABEL[item.status]) }}</span></UiChip>
        </div>
        <span v-else class="empty-note">{{ t('I don\'t see concrete topics yet. Name 2–3 concepts.') }}</span>
      </div>

      <div v-if="brief.formats.length" class="r-field">
        <span class="small-label">{{ t('Format') }}</span>
        <div class="pills">
          <UiChip
            v-for="format in brief.formats"
            :key="format.label"
            class="pill"
            :class="{ skip: !format.on }"
            :pressed="format.on"
            @click="overrides = toggleFormat(overrides, format.label)"
          >{{ format.label }}<span class="tag" :class="{ on: format.on }">{{ format.on ? '✓' : t('off') }}</span></UiChip>
        </div>
      </div>

      <div v-if="askDeadline" class="deadline">
        <span>{{ t('When is your deadline? I will pace the plan to it.') }}</span>
        <UiChoiceGroup
          :model-value="overrides.deadlineWeeks ?? -1"
          :options="deadlineOptions"
          :label="t('When is your deadline? I will pace the plan to it.')"
          @update:model-value="setDeadline"
        />
      </div>
      <UiButton v-else-if="overrides.deadlineWeeks !== undefined" variant="link" class="deadline-set" @click="setDeadline(undefined)">
        {{ t('Deadline: {0}', [t(DEADLINE_LABEL[overrides.deadlineWeeks])]) }}
      </UiButton>

      <p v-if="result.missing" class="missing">{{ result.missing }}</p>
    </div>

    <div v-else-if="status !== 'error'" class="placeholder">
      <span>{{ t('Here you will see what I pick out of your description:') }}</span>
      <span>· {{ t('your level and goal') }}</span>
      <span>· {{ t('the technologies you work with') }}</span>
      <span>· {{ t('topics to learn and to review') }}</span>
    </div>

    <div class="reading-foot">
      <div class="estimate">
        <div><strong>{{ estimate ? estimate.modules : '–' }}</strong><span>{{ t('modules') }}</span></div>
        <div><strong>{{ estimate ? estimate.lessons : '–' }}</strong><span>{{ t('lessons') }}</span></div>
        <div><strong>{{ estimate ? `${estimate.shortened ? '' : '~'}${estimate.weeks}` : '–' }}</strong><span>{{ t('weeks') }}</span></div>
        <span class="estimate-note">{{ t('A rough estimate. You will see the full plan before you start.') }}</span>
      </div>
      <slot name="actions" />
    </div>
  </aside>
</template>

<style scoped>
.reading {
  position: sticky;
  top: 24px;
  display: flex;
  flex-direction: column;
  gap: 14px;
  min-height: min(720px, calc(100vh - 160px));
  padding: 20px 22px;
  background: var(--surface);
  border: 2px solid var(--border);
  border-bottom-width: var(--edge);
  border-radius: var(--radius-4xl);
}
.reading-head {
  display: flex;
  align-items: center;
  gap: 12px;
}
.ling {
  flex: none;
}
.reading-title {
  display: flex;
  flex-direction: column;
  min-width: 0;
}
.reading-title strong {
  font-size: 17px;
  font-weight: 900;
}
.reading-title span {
  font-size: 13px;
  font-weight: 700;
  color: var(--muted);
}
.small-label {
  font-size: var(--text-xs);
  font-weight: var(--weight-black);
  letter-spacing: var(--tracking-caps);
  text-transform: uppercase;
  color: var(--muted);
}
.reading-body {
  display: flex;
  flex-direction: column;
  gap: 13px;
  transition: opacity 0.2s;
}
.reading-body.updating {
  opacity: 0.5;
}
.pair {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 14px;
}
.r-field {
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.value {
  font-size: 16px;
  font-weight: 900;
}
.value.unknown,
.empty-note {
  color: var(--muted);
}
.empty-note {
  font-size: 13px;
  font-weight: 700;
}
.pills {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}
.pill.chip {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  padding: 5px 5px 5px 11px;
  border: 2px solid var(--border);
  border-radius: var(--radius-pill);
  background: var(--bg);
  color: var(--text);
  font: inherit;
  font-size: 14px;
  font-weight: 800;
  cursor: pointer;
}
.pill.chip:hover {
  border-color: var(--color-accent-border);
}
.pill .tag {
  border-radius: var(--radius-pill);
  padding: 3px 8px;
  font-size: var(--text-xs);
  font-weight: 900;
  text-decoration: none;
}
.pill.refresh .tag,
.pill .tag.on {
  background: var(--color-accent-soft);
  color: var(--color-accent-ink);
}
.pill.basics .tag {
  background: var(--color-warning-soft);
  color: var(--color-warning-ink);
}
.pill.chip.skip {
  border-color: var(--divider);
  background: transparent;
  color: var(--muted);
  text-decoration: line-through;
}
.pill.skip .tag {
  background: var(--surface-2);
  color: var(--muted);
}
.deadline {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 12px 14px;
  border-radius: var(--radius-lg);
  background: var(--color-warning-soft);
  color: var(--color-warning-ink);
  font-size: 14px;
  font-weight: 800;
}
.deadline-set {
  align-self: flex-start;
}
.missing {
  margin: 0;
  padding: 10px 12px;
  border-radius: var(--radius-lg);
  background: var(--surface-2);
  color: var(--text-2);
  font-size: 14px;
  font-weight: 700;
}
.problem {
  color: var(--color-danger-ink);
  font-weight: 700;
  overflow-wrap: anywhere;
}
.placeholder {
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 20px 0;
  color: var(--muted);
  font-size: 15px;
  font-weight: 700;
  line-height: 1.5;
}
.reading-foot {
  margin-top: auto;
  display: flex;
  flex-direction: column;
  gap: 12px;
  padding-top: 14px;
  border-top: 2px solid var(--divider);
}
.estimate {
  display: flex;
  align-items: flex-end;
  gap: 22px;
}
.estimate div {
  display: flex;
  flex-direction: column;
}
.estimate strong {
  font-family: var(--mono);
  font-size: 24px;
  font-weight: 700;
}
.estimate div span {
  font-size: 12px;
  font-weight: 800;
  color: var(--muted);
}
.estimate-note {
  margin-left: auto;
  max-width: 160px;
  font-size: 12px;
  font-weight: 700;
  color: var(--muted);
  text-align: right;
  line-height: 1.4;
}
@media (max-width: 1100px) {
  .reading {
    position: static;
    min-height: 0;
  }
}
</style>
