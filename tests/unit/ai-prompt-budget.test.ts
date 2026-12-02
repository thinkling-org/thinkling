import { describe, expect, it } from 'vitest'
import { lessonTask, planTask, refinePlanTask, SYSTEM_JSON, traceTask, withResponseLanguage } from '../../server/prompts.ts'
import type { Exercise, Lesson, LessonKind, Plan, Profile, Runtime } from '../../src/domain.ts'

const profile: Profile = {
  description: 'I know JavaScript and want to use it at work. I learn through short runnable examples.',
  minutesPerDay: 30, style: 'balanced',
}
const current: Lesson = {
  id: 'current', title: 'Closures', focus: 'Trace when a variable is captured.', status: 'current', kind: 'code',
}
const basePlan: Plan = {
  title: 'Programming fundamentals', goal: 'Understand programming constructs', summary: '',
  level: 'Mid', levelSummary: 'Uses JavaScript at work', language: 'javascript', durationWeeks: 2, weakSpots: [], createdAt: 0,
  modules: [{ id: 'functions', title: 'Functions', week: 1, description: 'Read small functions', lessons: [current] }],
}
const traceExercise: Exercise = {
  ...current, type: 'choice', stage: 'check', prompt: 'Which value is returned?',
  code: 'let x = 1;\nfunction read() { return x; }\nx = 2;\nconsole.log(read());',
  codeLanguage: 'javascript', options: ['1', '2', 'Unselected distractor'], correctIndex: 1,
}

function bytes(task: { prompt: string; schema: object }) {
  return Buffer.byteLength(task.prompt) + Buffer.byteLength(JSON.stringify(task.schema))
    + Buffer.byteLength(withResponseLanguage(SYSTEM_JSON, 'en'))
}

function lesson(kind: LessonKind, blocks: string[] | undefined, runtime: Runtime, planOverrides: Partial<Plan> = {}) {
  const plan = { ...basePlan, ...planOverrides, modules: [{ ...basePlan.modules[0], lessons: [{ ...current, kind, blocks }] }] }
  return lessonTask({ profile, plan, moduleIndex: 0, lessonIndex: 0, runtime })
}

describe('model request budgets', () => {
  it('keeps typical requests below their byte budgets at the provider boundary', () => {
    expect(bytes(lesson('code', [], 'browser'))).toBeLessThan(8_000)
    expect(bytes(lesson('mixed', ['step-trace'], 'browser'))).toBeLessThan(9_200)
    expect(bytes(lesson('design', undefined, 'browser'))).toBeLessThan(13_600)
    expect(bytes(lesson('code', ['gradient-descent'], 'docker', { domain: 'machine-learning', language: 'python' }))).toBeLessThan(12_100)
    expect(bytes(lesson('test', [], 'review', { language: 'python' }))).toBeLessThan(6_200)
    expect(bytes(traceTask({ exercise: traceExercise, chosenIndex: 0 }))).toBeLessThan(2_900)
  })

  it('keeps older and future lessons outside a bounded window out of context', () => {
    const history = Array.from({ length: 30 }, (_, i): Lesson => ({
      ...current, id: `past-${i}`, status: 'done', focus: `History ${i}: ${'x'.repeat(400)}`,
    }))
    const makePlan = (completed: Lesson[]): Plan => ({ ...basePlan, modules: [{
      ...basePlan.modules[0], lessons: [...completed, { ...current, blocks: [] }, { ...current, focus: 'Unrelated future topic' }],
    }] })
    const task = (completed: Lesson[]) => lessonTask({ profile, plan: makePlan(completed), moduleIndex: 0, lessonIndex: completed.length, weakSpots: Array(30).fill('needs practice') })
    expect(task(history)).toEqual(task(history.slice(-4)))
    expect(task(history).prompt).not.toContain('Unrelated future topic')
  })

  it('teaches a framework mechanism from the start in both a new plan and a revision', () => {
    const planning = planTask(profile)
    const revision = refinePlanTask({ ...profile, plan: basePlan, feedback: 'Improve the first lesson' })
    for (const task of [planning, revision]) {
      expect(task.prompt).toContain('Order prerequisites before the first task or assessment that needs them')
      expect(task.prompt).toContain('For a language curriculum, start with the first useful program or expression')
      expect(task.prompt).toContain('template, script setup and scoped styles')
      expect(task.prompt).toContain('a route and changing its response')
      expect(task.prompt).toContain('describe reloads or other unsupported interactions as manual demonstrations')
    }
  })

  it('keeps project practice short and assesses the learning goal instead of browser test selectors', () => {
    const plan: Plan = { ...basePlan, framework: 'Vue', modules: [{ ...basePlan.modules[0], lessons: [
      { ...current, title: 'Read a component', focus: 'Render a script value in a Vue template.', blocks: [] },
      { ...current, focus: 'Bind an attribute with v-bind' },
      { ...current, focus: 'Handle a click using @click' },
      { ...current, focus: 'Later unrelated project topic' },
    ] }] }
    const task = lessonTask({
      profile, plan, moduleIndex: 0, lessonIndex: 0, runtime: 'project',
      project: { environment: 'project-example', files: [{ path: 'src/App.vue', content: '<template><h1>Books</h1></template>' }] },
    })
    expect(task.prompt).toContain('Use 4–7 cards')
    expect(task.prompt).toContain('At least 2 guided coding tasks')
    expect(task.prompt).toContain('Keep test IDs, selectors, fixture names and test harness details out of learner-facing prompts')
    expect(task.prompt).toContain('A "learn" card is a read-only worked example')
    expect(task.prompt).toContain('Put instructions for editing and running the project on these cards only')
    expect(task.prompt).toContain('On code cards, use the Build preview action')
    expect(task.prompt).toContain('Upcoming topics to leave for later lessons: Bind an attribute with v-bind; Handle a click using @click')
    expect(task.prompt).not.toContain('Later unrelated project topic')
    expect(bytes(task)).toBeLessThan(12_000)
  })

  it('uses strict per-card fields and includes only the active runtime scaffold', () => {
    const browser = lesson('code', [], 'browser')
    const docker = lesson('code', [], 'docker')
    const getCard = (task: typeof browser, type: Exercise['type']) =>
      task.schema.properties.exercises.items.anyOf.find((item) => item.properties.type.enum[0] === type)
    const choice = getCard(browser, 'choice')
    const browserCode = getCard(browser, 'code')
    const dockerCode = getCard(docker, 'code')
    expect(browser.prompt).toContain('Use 7–9 cards')
    expect(browser.prompt).toContain('At least 3 practice cards')
    expect(choice.additionalProperties).toBe(false)
    expect(choice.required).toContain('correctIndex')
    expect(choice.required).not.toContain('starterCode')
    expect(choice.required).not.toContain('hint')
    expect(browserCode.required).toContain('starterCode')
    expect(browserCode.required).not.toContain('files')
    expect(dockerCode.required).toContain('files')
    expect(dockerCode.required).not.toContain('starterCode')
    expect(getCard(lesson('design', [], 'docker'), 'code')).toBeUndefined()
    expect(getCard(lesson('test', [], 'browser'), 'learn')).toBeUndefined()
  })
})

describe('compact code trace', () => {
  it('sends code, the expected answer and the chosen wrong answer without other options', () => {
    const task = traceTask({ exercise: traceExercise, chosenIndex: 0 })
    expect(task.prompt).toContain('4| console.log(read());')
    expect(task.prompt).toContain('Expected answer: 2')
    expect(task.prompt).toContain('Learner chose: 1')
    expect(task.prompt).not.toContain('Unselected distractor')
    expect(traceTask({ exercise: traceExercise, chosenIndex: 1 }).prompt).not.toContain('Learner chose')
  })

  it('rebuilds memory, changed markers and console output from deltas', () => {
    const x = { name: 'x', kind: 'number', value: '1' }
    const y = { name: 'y', kind: 'string', value: '"a"' }
    const raw = { steps: [
      { line: 1, memoryChanges: [x], outOfScope: [], printed: [] },
      { line: 2, memoryChanges: [y], outOfScope: [], printed: ['1'] },
      { line: 3, memoryChanges: [], outOfScope: ['y'], printed: ['a'] },
    ] }
    const trace = traceTask({ exercise: traceExercise }).decode(raw)
    expect(trace.steps).toEqual([
      { line: 1, memory: [{ ...x, changed: true }], output: [] },
      { line: 2, memory: [{ ...x, changed: false }, { ...y, changed: true }], output: ['1'] },
      { line: 3, memory: [{ ...x, changed: false }], output: ['1', 'a'] },
    ])
  })
})
