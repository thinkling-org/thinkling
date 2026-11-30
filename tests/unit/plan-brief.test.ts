import { describe, expect, it } from 'vitest'
import { applyOverrides, emptyOverrides, estimatePlan, itemKey, nextStatus, normalizeUnderstanding, toggleFormat } from '../../src/lib/plan-brief.ts'
import type { BriefOverrides } from '../../src/lib/plan-brief.ts'
import { planTask, refinePlanTask, understandTask } from '../../server/prompts.ts'
import type { Plan } from '../../src/domain.ts'

const understanding = normalizeUnderstanding({
  level: 'Senior frontend', goal: 'Job interview', domain: 'programming',
  technologies: [{ name: 'Vue', status: 'refresh' }, { name: 'vue', status: 'basics' }, { name: 'TypeScript', status: 'basics' }],
  topics: [{ name: 'closures', status: 'refresh' }, { name: 'event loop', status: 'weird' as any }, { name: '  ', status: 'basics' }],
  formats: ['interview questions', 'interview questions', 'coding tasks'],
  askDeadline: true, missing: '', ready: true,
})

describe('plan brief', () => {
  it('normalizes the reading: unique names, valid statuses, no blanks', () => {
    expect(understanding.technologies).toEqual([{ name: 'Vue', status: 'refresh' }, { name: 'TypeScript', status: 'basics' }])
    expect(understanding.topics).toEqual([{ name: 'closures', status: 'refresh' }, { name: 'event loop', status: 'refresh' }])
    expect(understanding.formats).toEqual(['interview questions', 'coding tasks'])
    expect(normalizeUnderstanding(null)).toMatchObject({ domain: 'programming', ready: false, technologies: [] })
  })

  it('keeps corrections by name across readings and cycles the status', () => {
    expect(['refresh', 'basics', 'skip'].map((s) => nextStatus(s as any))).toEqual(['basics', 'skip', 'refresh'])
    let overrides: BriefOverrides = { ...emptyOverrides(), items: { [itemKey('technology', ' typescript ')]: 'skip' as const }, deadlineWeeks: 2 }
    overrides = toggleFormat(overrides, 'Coding tasks')
    const brief = applyOverrides(understanding, overrides)
    expect(brief.technologies[1]).toEqual({ name: 'TypeScript', status: 'skip' })
    expect(brief.formats).toEqual([{ label: 'interview questions', on: true }, { label: 'coding tasks', on: false }])
    expect(brief.deadlineWeeks).toBe(2)
    expect(applyOverrides(understanding, { ...emptyOverrides(), deadlineWeeks: 0 }).deadlineWeeks).toBeNull()
  })

  it('estimates the plan size and caps it at the deadline', () => {
    const brief = applyOverrides(understanding, emptyOverrides())
    expect(estimatePlan(brief, 30)).toEqual({ modules: 4, lessons: 23, weeks: 2, shortened: false })
    expect(estimatePlan({ ...brief, deadlineWeeks: 1 }, 15)).toMatchObject({ weeks: 1, shortened: true })
    const allSkipped = applyOverrides(understanding, { ...emptyOverrides(), items: Object.fromEntries(
      [['technology', 'Vue'], ['technology', 'TypeScript'], ['topic', 'closures'], ['topic', 'event loop']].map(([k, n]) => [itemKey(k as any, n), 'skip']),
    ) })
    expect(estimatePlan(allSkipped, 30)).toBeNull()
  })
})

describe('understanding in prompts', () => {
  const profile = { description: 'Senior Vue developer preparing for interviews', minutesPerDay: 30, style: 'code' as const }
  const brief = {
    level: 'Senior frontend', goal: 'Job interview',
    technologies: [{ name: 'Vue', status: 'refresh' as const }, { name: 'TypeScript', status: 'skip' as const }],
    topics: [{ name: 'closures', status: 'basics' as const }],
    formats: [{ label: 'interview questions', on: true }, { label: 'simulations', on: false }],
    deadlineWeeks: 2,
  }

  it('asks for a short reading with a strict schema', () => {
    const task = understandTask(profile)
    expect(task.schema.required).toEqual(['level', 'goal', 'domain', 'technologies', 'topics', 'formats', 'askDeadline', 'missing', 'ready'])
    expect(task.prompt).toContain(profile.description)
    expect(task.prompt).toContain('"askDeadline"')
  })

  it('gives the planner the confirmed reading, or nothing for older profiles', () => {
    const prompt = planTask({ ...profile, brief }).prompt
    expect(prompt).toContain('Technologies: Vue (review), TypeScript (skip, no lessons)')
    expect(prompt).toContain('Topics: closures (from the basics)')
    expect(prompt).toContain('Wanted ways of learning: interview questions')
    expect(prompt).toContain('Not wanted: simulations')
    expect(prompt).toContain('"durationWeeks" must not exceed 2')
    expect(planTask(profile).prompt).not.toContain('confirmed reading')
    const plan = { title: 'P', modules: [] } as unknown as Plan
    expect(refinePlanTask({ ...profile, brief, plan, feedback: 'shorter' }).prompt).toContain('confirmed reading')
  })
})
