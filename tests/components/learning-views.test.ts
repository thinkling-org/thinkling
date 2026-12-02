// @vitest-environment jsdom

import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import { createPinia, disposePinia } from 'pinia'
import { createMemoryHistory, createRouter } from 'vue-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useApp } from '../../src/stores/app.ts'
import type { Plan } from '../../src/domain.ts'
import StartView from '../../src/views/StartView.vue'
import PlanView from '../../src/views/PlanView.vue'
import PathView from '../../src/views/PathView.vue'
import FlashcardsView from '../../src/views/FlashcardsView.vue'
import SettingsView from '../../src/views/SettingsView.vue'
import PlaygroundView from '../../src/views/PlaygroundView.vue'

vi.mock('../../src/lib/sfx.ts', () => ({ play: vi.fn(), prepareSfx: vi.fn() }))
vi.mock('../../src/components/SandboxIDE.vue', () => ({ default: { props: ['wsId', 'language', 'mainFile'], template: '<div class="sandbox" :data-language="language">{{ wsId }} {{ mainFile }}</div>' } }))
enableAutoUnmount(afterEach)
let pinia: ReturnType<typeof createPinia>
let app: ReturnType<typeof useApp>

function plan(): Plan {
  return { title: 'JavaScript foundations', summary: 'A practical plan', goal: 'Learn JavaScript', level: 'Intermediate', levelSummary: 'Practice needed', language: 'javascript', durationWeeks: 2, weakSpots: [], createdAt: 1, modules: [
    { id: 'm0', title: 'Functions', description: 'Function basics', week: 1, lessons: [
      { id: 'l0', title: 'Closures', focus: 'Captured variables', kind: 'theory', status: 'done' },
      { id: 'l1', title: 'Callbacks', focus: 'Async callbacks', kind: 'code', status: 'current' },
      { id: 'l2', title: 'Quiz', focus: 'Check understanding', kind: 'test', status: 'locked' },
    ] },
    { id: 'm1', title: 'Objects', description: 'Objects', week: 2, lessons: [{ id: 'l3', title: 'Prototypes', focus: 'Prototype chain', kind: 'code', status: 'locked' }] },
  ] }
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] })
  vi.setSystemTime(new Date(2026, 0, 1, 12))
  pinia = createPinia(); app = useApp(pinia)
  vi.spyOn(app, 'prefetchNext').mockImplementation(() => {})
  vi.spyOn(app, 'generatePlan').mockResolvedValue(undefined)
  vi.spyOn(app, 'refinePlan').mockResolvedValue(undefined)
  vi.spyOn(app, 'saveNow').mockResolvedValue(undefined)
  vi.spyOn(app, 'refreshStatus').mockResolvedValue(undefined)
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json({ models: [] })))
  vi.stubGlobal('confirm', vi.fn().mockReturnValue(false))
  Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', { configurable: true, value: vi.fn() })
})
afterEach(() => {
  disposePinia(pinia); vi.restoreAllMocks(); vi.unstubAllGlobals(); vi.clearAllTimers(); vi.useRealTimers()
  Reflect.deleteProperty(HTMLElement.prototype, 'scrollIntoView')
})

async function render(component: any, path = '/start') {
  const router = createRouter({ history: createMemoryHistory(), routes: ['/', '/start', '/plan', '/path', '/review', '/settings', '/setup', '/lesson/:id'].map((path) => ({ path, component: { template: '<div />' } })) })
  await router.push(path)
  const wrapper = mount(component, { global: { plugins: [pinia, router], stubs: { AppShell: { template: '<main><slot /></main>' } } } })
  await flushPromises()
  return { wrapper, router }
}
const button = (wrapper: Awaited<ReturnType<typeof render>>['wrapper'], text: string) => wrapper.findAll('button').find((button) => button.text() === text)!

const reading = {
  level: 'Senior frontend', goal: 'Job interview', domain: 'programming',
  technologies: [{ name: 'Vue', status: 'refresh' }, { name: 'TypeScript', status: 'basics' }],
  topics: [{ name: 'closures', status: 'refresh' }, { name: 'event loop', status: 'refresh' }],
  formats: ['interview questions'], askDeadline: true, missing: '', ready: true,
}
const ndjson = (data: unknown) => new Response(`${JSON.stringify({ type: 'done', data })}\n`)

describe('new learning plan', () => {
  const understandCalls = () => vi.mocked(fetch).mock.calls.filter(([url]) => url === '/api/ai/understand')
  const reply = (data: unknown) => vi.mocked(fetch).mockImplementation(async (url) => (
    String(url) === '/api/ai/understand' ? (data instanceof Response ? data : ndjson(data)) : Response.json({ models: [] })
  ))

  it('checks the description only on request and sends the confirmed reading with the plan', async () => {
    reply(reading)
    const { wrapper, router } = await render(StartView)
    expect(button(wrapper, 'Continue').attributes('disabled')).toBeDefined()
    expect(wrapper.get('.next-step').text()).toContain('Next step: I will show how I understand your description.')
    await wrapper.get('textarea').setValue('  Senior Vue developer. Before interviews I want to review closures and the event loop. Weak in TypeScript.  ')
    await button(wrapper, '45 min').trigger('click')
    await button(wrapper, 'Balanced').trigger('click')
    // Typing never calls the model; each reading costs tokens.
    await vi.advanceTimersByTimeAsync(5000)
    expect(understandCalls()).toHaveLength(0)
    await button(wrapper, 'Continue').trigger('click'); await flushPromises()
    expect(understandCalls()).toHaveLength(1)
    expect(JSON.parse(String(understandCalls()[0][1].body))).toMatchObject({ minutesPerDay: 45, style: 'balanced', effort: 'low' })
    expect(wrapper.get('.reading').text()).toContain('Senior frontend')

    // The learner corrects the reading: skip TypeScript, drop interview questions, answer the deadline.
    const typescript = () => wrapper.findAll('.pill').find((pill) => pill.text().startsWith('TypeScript'))
    expect(typescript().text()).toBe('TypeScriptfrom basics')
    await typescript().trigger('click')
    expect(typescript().text()).toBe('TypeScriptskip')
    await wrapper.findAll('.pill').find((pill) => pill.text().startsWith('interview questions')).trigger('click')
    await button(wrapper, 'In 2 weeks').trigger('click')
    expect(wrapper.get('.deadline-set').text()).toBe('Deadline: In 2 weeks')

    await button(wrapper, 'Generate plan').trigger('click')
    await flushPromises()
    expect(app.generatePlan).toHaveBeenCalledExactlyOnceWith({
      description: 'Senior Vue developer. Before interviews I want to review closures and the event loop. Weak in TypeScript.',
      minutesPerDay: 45,
      style: 'balanced',
      brief: {
        level: 'Senior frontend', goal: 'Job interview',
        technologies: [{ name: 'Vue', status: 'refresh' }, { name: 'TypeScript', status: 'skip' }],
        topics: reading.topics,
        formats: [{ label: 'interview questions', on: false }],
        deadlineWeeks: 2,
      },
    })
    expect(router.currentRoute.value.path).toBe('/plan')
  })

  it('asks for a new check after an edit and offers a plan without checking when the check fails', async () => {
    reply({ ...reading, ready: false, missing: 'Which topics?' })
    const { wrapper } = await render(StartView)
    await wrapper.get('textarea').setValue('I want to get better at programming in my daily work.')
    await wrapper.get('textarea').trigger('keydown', { key: 'Enter', ctrlKey: true }); await flushPromises()
    expect(wrapper.get('.missing').text()).toBe('Which topics?')
    expect(button(wrapper, 'Generate plan').attributes('disabled')).toBeDefined()
    expect(button(wrapper, 'Generate without checking').attributes('disabled')).toBeUndefined()

    reply(Response.json({ error: 'CLI crashed' }, { status: 500 }))
    await wrapper.get('textarea').setValue('I want to get better at programming in my daily work with closures.')
    expect(wrapper.get('.reading-body').classes()).toContain('updating')
    expect(wrapper.text()).toContain('The description changed. Click Continue and I will read it again.')
    await button(wrapper, 'Continue').trigger('click'); await flushPromises()
    expect(wrapper.get('.problem').text()).toContain('CLI crashed')
    await button(wrapper, 'Generate without checking').trigger('click')
    expect(app.generatePlan).toHaveBeenCalledWith(expect.not.objectContaining({ brief: expect.anything() }))
  })

  it('generates a plan from a confirmed goal even when no topics or technologies were identified', async () => {
    reply({ ...reading, technologies: [], topics: [] })
    const { wrapper } = await render(StartView)
    await wrapper.get('textarea').setValue('I want to prepare for a job interview.')
    await button(wrapper, 'Continue').trigger('click'); await flushPromises()
    await button(wrapper, 'Generate plan').trigger('click'); await flushPromises()
    expect(app.generatePlan).toHaveBeenCalledWith(expect.objectContaining({
      brief: expect.objectContaining({ goal: 'Job interview', topics: [], technologies: [] }),
    }))
  })

  it('fills a template with placeholders and prevents duplicate submissions while generation is running', async () => {
    const { wrapper } = await render(StartView)
    await button(wrapper, 'Interview preparation').trigger('click')
    expect(wrapper.get<HTMLTextAreaElement>('textarea').element.value).toContain('[technologies]')
    expect(button(wrapper, 'Interview preparation').attributes('aria-pressed')).toBe('true')
    expect(wrapper.text()).toContain('Fill in the parts in [brackets]')
    app.gen.status = 'running'
    await wrapper.get('textarea').trigger('keydown', { key: 'Enter', ctrlKey: true })
    expect(understandCalls()).toHaveLength(0)
    expect(app.generatePlan).not.toHaveBeenCalled()
  })

  it('restores the existing profile without checking it and explains replacement and unavailable providers', async () => {
    app.plan = plan()
    app.profile = { description: 'Existing learning goal description that is long enough', minutesPerDay: 60, style: 'theory' }
    app.status = { providers: { claude: { available: false } } } as any
    const { wrapper } = await render(StartView)
    expect(wrapper.get<HTMLTextAreaElement>('textarea').element.value).toBe(app.profile.description)
    expect(understandCalls()).toHaveLength(0)
    expect(wrapper.get('.note').text()).toContain('JavaScript foundations')
    expect(wrapper.get('.my-plan').attributes('href')).toBe('/path')
    expect(wrapper.text()).toContain('CLI not found')
    expect(button(wrapper, 'Continue').attributes('disabled')).toBeDefined()
    expect(button(wrapper, '60+ min').attributes('aria-checked')).toBe('true')
  })
})

describe('plan preview and revision', () => {
  it('shows partial progress as plan modules arrive', async () => {
    app.gen.status = 'running'
    const { wrapper } = await render(PlanView, '/plan')
    expect(wrapper.get('h1').text()).toBe('Building your study plan')
    expect(wrapper.findAll('.step.active')).toHaveLength(1)
    app.gen.partial = { goal: 'Learn JS', level: 'Beginner', modules: plan().modules }
    await flushPromises()
    expect(wrapper.findAll('.step.done')).toHaveLength(2)
    expect(wrapper.text()).toContain('2 ready')
    expect(wrapper.get('#refine').attributes('disabled')).toBeDefined()
  })

  it('expands modules, submits revisions and starts the learning path', async () => {
    app.plan = plan()
    const preparation = Promise.withResolvers<void>()
    const prepareEnvironment = vi.spyOn(app, 'preparePlanEnvironment').mockReturnValue(preparation.promise)
    const { wrapper, router } = await render(PlanView, '/plan')
    await wrapper.get('.mod-head').trigger('click')
    expect(wrapper.text()).toContain('Captured variables')
    expect(wrapper.get('a[href="/lesson/l0"]').text()).toBe('Review')
    expect(wrapper.get('a[href="/lesson/l1"]').text()).toBe('Start')
    expect(wrapper.find('a[href="/lesson/l2"]').exists()).toBe(false)
    await wrapper.get('#refine').setValue('  Add more practice  ')
    await wrapper.get('form').trigger('submit')
    expect(app.refinePlan).toHaveBeenCalledWith('Add more practice')
    expect(prepareEnvironment).not.toHaveBeenCalled()
    expect(wrapper.get<HTMLInputElement>('#refine').element.value).toBe('')
    await button(wrapper, 'Go to the learning path').trigger('click')
    await flushPromises()
    expect(prepareEnvironment).toHaveBeenCalledTimes(1)
    expect(app.prefetchNext).toHaveBeenCalledTimes(1)
    expect(router.currentRoute.value.path).toBe('/path')
    preparation.resolve()
  })

  it('retries a failed first generation using the saved profile', async () => {
    app.profile = { description: 'Learn JavaScript functions', minutesPerDay: 30, style: 'code' }
    app.gen.status = 'error'; app.gen.error = 'Provider offline'
    const { wrapper } = await render(PlanView, '/plan')
    expect(wrapper.get('.err').text()).toContain('Provider offline')
    await button(wrapper, 'Try again').trigger('click')
    expect(app.generatePlan).toHaveBeenCalledWith(app.profile)
  })

  it('returns to the original plan after a failed revision', async () => {
    app.plan = plan(); app.gen.status = 'error'; app.gen.mode = 'refinePlan'
    const { wrapper } = await render(PlanView, '/plan')
    await button(wrapper, 'OK').trigger('click')
    expect(app.gen.status).toBe('done')
    expect(wrapper.find('.err').exists()).toBe(false)
  })
})

describe('learning path', () => {
  it('opens lesson details, gates locked lessons, navigates to current lessons and removes weak points', async () => {
    app.plan = plan(); app.weakSpots = ['Closures']
    const { wrapper, router } = await render(PathView, '/path')
    expect(app.prefetchNext).toHaveBeenCalledTimes(1)
    await wrapper.get('.node.locked').trigger('click')
    expect(wrapper.get('[role="dialog"]').text()).toContain('Complete earlier lessons')
    expect(wrapper.find('[role="dialog"] button').exists()).toBe(false)
    await wrapper.get('.node.current').trigger('click')
    expect(wrapper.get('[role="dialog"]').attributes('aria-label')).toBe('Callbacks')
    await wrapper.get('[role="dialog"] button').trigger('click')
    await flushPromises()
    expect(router.currentRoute.value.path).toBe('/lesson/l1')
    await wrapper.get('[aria-label="Remove Closures"]').trigger('click')
    expect(app.weakSpots).toEqual([])
    await wrapper.get('.path').trigger('click')
    expect(wrapper.find('[role="dialog"]').exists()).toBe(false)
  })

  it('shows completion and caps daily progress at 100 percent', async () => {
    app.plan = plan()
    app.plan.modules.forEach((module) => module.lessons.forEach((lesson) => { lesson.status = 'done' }))
    app.addTime(3600)
    const { wrapper } = await render(PathView, '/path')
    expect(wrapper.text()).toContain('Plan complete!')
    expect(wrapper.findAll('.banner.done')).toHaveLength(2)
    expect(wrapper.get('.goal .bar div').attributes('style')).toContain('width: 100%')
    await wrapper.get('.node.done').trigger('click')
    expect(wrapper.get('[role="dialog"] button').text()).toBe('Review +5 XP')
  })
})

describe('flashcard library', () => {
  it('shows the empty-deck state', async () => {
    const { wrapper } = await render(FlashcardsView)
    expect(wrapper.get('.empty').text()).toContain('Your deck is empty')
    expect(wrapper.find('a[href="/review?all=1"]').exists()).toBe(false)
  })

  it('sorts, filters, searches, expands and deletes cards', async () => {
    app.addFlashcards([{ front: 'Closures', back: 'Captured variables' }, { front: 'Promises', back: 'Future result' }, { front: 'Arrays', back: 'Indexed collection' }], 'Functions')
    app.flashcards[0].due += 86_400_000
    app.flashcards[0].interval = 4
    app.flashcards[1].lapses = 1
    const { wrapper } = await render(FlashcardsView)
    expect(wrapper.findAll('.f').map((item) => item.text())).toEqual(['Promises', 'Arrays', 'Closures'])
    await button(wrapper, 'Hard').trigger('click')
    expect(wrapper.findAll('.f').map((item) => item.text())).toEqual(['Promises'])
    await button(wrapper, 'Due for review').trigger('click')
    expect(wrapper.findAll('.item')).toHaveLength(2)
    await button(wrapper, 'All').trigger('click')
    await wrapper.get('input').setValue('CAPTURED')
    expect(wrapper.findAll('.item')).toHaveLength(1)
    await wrapper.get('.ih').trigger('click')
    expect(wrapper.get('.back').text()).toBe('Captured variables')
    await button(wrapper, 'Delete').trigger('click')
    expect(app.flashcards).toHaveLength(2)
    expect(wrapper.get('.empty').text()).toContain('No flashcards match')
  })
})

describe('settings and playground', () => {
  it('changes sound and runtime settings and saves CLI paths', async () => {
    app.docker = { available: true, version: 'test' }
    const { wrapper } = await render(SettingsView, '/settings')
    await button(wrapper, 'Off').trigger('click')
    expect(app.settings.sound).toBe(false)
    expect(wrapper.get('input[type="range"]').attributes('disabled')).toBeDefined()
    await button(wrapper, 'On').trigger('click')
    await wrapper.get('input[type="range"]').setValue('0.25')
    expect(app.settings.volume).toBe(0.25)
    await button(wrapper, 'In a container — Node and terminal').trigger('click')
    expect(app.settings.jsRuntime).toBe('docker')
    await wrapper.get('#cbin').setValue('C:/bin/claude.exe')
    await wrapper.get('#cbin').trigger('change')
    await flushPromises()
    expect(app.settings.claudeBin).toBe('C:/bin/claude.exe')
    expect(app.saveNow).toHaveBeenCalled()
    expect(app.refreshStatus).toHaveBeenCalled()
  })

  it('only resets learning data after confirmation and navigates to a new plan', async () => {
    app.plan = plan(); app.addXp(10)
    const { wrapper, router } = await render(SettingsView, '/settings')
    await button(wrapper, 'Clear all data').trigger('click')
    expect(app.stats.xp).toBe(10)
    vi.mocked(confirm).mockReturnValue(true)
    await button(wrapper, 'Clear all data').trigger('click')
    await flushPromises()
    expect(app.plan).toBeNull()
    expect(app.stats.xp).toBe(0)
    expect(router.currentRoute.value.path).toBe('/start')
  })

  it('opens the setup wizard', async () => {
    const { wrapper, router } = await render(SettingsView, '/settings')
    await button(wrapper, 'Setup wizard').trigger('click')
    await flushPromises()
    expect(router.currentRoute.value.path).toBe('/setup')
  })

  it('installs dictation directly in Settings without waiting for unrelated setup jobs', async () => {
    let installed = false
    const pendingJob = { status: 'running', log: ['Installing Faster Whisper'] }
    const otherJob = { status: 'running', log: ['Building a sandbox image'] }
    const fetchMock = vi.mocked(fetch).mockImplementation(async (path) => {
      if (path === '/api/setup/status') {
        return Response.json({
          dictation: { installed, python: '3.12', pythonTested: true, downloadMB: 560 },
          jobs: { sandbox: otherJob },
        })
      }
      if (path === '/api/setup/jobs/dictation') return Response.json(pendingJob)
      if (path === '/api/setup/jobs') {
        installed = true
        return Response.json({ sandbox: otherJob, dictation: { status: 'done', log: ['Done'] } })
      }
      return Response.json({ models: [] })
    })

    const { wrapper, router } = await render(SettingsView, '/settings')
    const section = wrapper.get('section[aria-labelledby="dictation-settings-label"]')
    expect(section.text()).toContain('Not installed')
    expect(fetchMock).not.toHaveBeenCalledWith('/api/setup/jobs/dictation', expect.anything())
    await button(wrapper, 'Install dictation').trigger('click')
    await flushPromises()
    expect(fetchMock).toHaveBeenCalledWith('/api/setup/jobs/dictation', expect.objectContaining({ method: 'POST' }))
    expect(section.text()).toContain('Installing Faster Whisper')
    expect(button(wrapper, 'Installing…').attributes('disabled')).toBeDefined()

    await vi.advanceTimersByTimeAsync(1000)
    expect(section.text()).toContain('Dictation ready')
    expect(app.refreshStatus).toHaveBeenCalledTimes(1)
    expect(router.currentRoute.value.path).toBe('/settings')
  })

  it('uses the plan language and switches sandbox starters', async () => {
    app.plan = { ...plan(), language: 'go' }
    app.docker = { available: true, envs: { go: 'Go', python: 'Python', unknown: 'Unknown' } }
    const { wrapper } = await render(PlaygroundView)
    expect(wrapper.get('.sandbox').attributes('data-language')).toBe('go')
    await button(wrapper, 'Python').trigger('click')
    expect(wrapper.get('.sandbox').attributes('data-language')).toBe('python')
    expect(wrapper.get('.sandbox').text()).toContain('play-python')
    expect(wrapper.text()).not.toContain('Unknown')
  })

  it('rechecks status when Docker is unavailable', async () => {
    app.docker = { available: false }
    const { wrapper } = await render(PlaygroundView)
    expect(wrapper.text()).toContain("Docker isn't running.")
    await button(wrapper, 'check again').trigger('click')
    expect(app.refreshStatus).toHaveBeenCalledTimes(1)
    expect(wrapper.find('.sandbox').exists()).toBe(false)
  })
})
