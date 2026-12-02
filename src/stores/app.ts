import { t } from '../lib/i18n.ts'
import { defineStore } from 'pinia'
import { ai, getJSON } from '../lib/api.ts'
import { newCard, reviewFlashcard } from '../lib/srs.ts'
import { normalizeLocale } from '../lib/languages.ts'
import { createLearnerStateSaver, emptyLearnerState, loadLearnerState } from '../lib/learner-state.ts'
import { calculateLessonCompletion } from '../lib/lesson-completion.ts'
import { LESSON_FORMAT } from '../lib/lesson-flow.ts'
import { prepareLessonContent } from '../lib/generated-lesson.ts'
import { prepareStudyPlan, updateLessonAvailability, type GeneratedPlan } from '../lib/study-plan.ts'
import { sandboxEnvironment } from '../lib/plan-domains.ts'
import { sandbox } from '../lib/sandbox.ts'
import { usesProjectPreview, usesSandbox } from '../lib/project-exercise.ts'
import { projectRuntime, type PreparedProject, type ProjectRecipe } from '../lib/project-recipe.ts'
import type {
  AppStatus, CachedLesson, FlashcardText, LessonContent, LessonKind, LessonLocation,
  PersistedState, Plan, PlanPreview, Profile, ProviderId, Rating, Runtime, SandboxStatus,
} from '../domain.ts'

const today = () => new Date().toLocaleDateString('sv-SE') // YYYY-MM-DD w strefie lokalnej
const dayDiff = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 86_400_000)

function lessonHasCode(kind?: LessonKind) {
  return kind === 'code' || kind === 'mixed' || kind === 'test'
}

export const GEMS = [
  ['#F0386B', '#FF8FAE'],
  ['#F59E0B', '#FFD27A'],
  ['#2BC872', '#7CF2B0'],
  ['#3B82F6', '#93C5FD'],
  ['#A855F7', '#D8B4FE'],
  ['#14B8A6', '#5EEAD4'],
  ['#F97316', '#FDBA74'],
  ['#EC4899', '#F9A8D4'],
]

const pendingStateLoads = new WeakMap<object, Promise<void>>()
const stateSavers = new WeakMap<object, ReturnType<typeof createLearnerStateSaver>>()
const pendingLessonsByPlan = new WeakMap<Plan, Map<string, Promise<CachedLesson>>>()
const dockerStatusRequests = new WeakMap<object, Promise<SandboxStatus>>()

function stateSaver(store: { loadFailed: boolean; persisted: () => PersistedState }) {
  let saver = stateSavers.get(store)
  if (!saver) {
    saver = createLearnerStateSaver(() => {
      if (store.loadFailed || pendingStateLoads.has(store)) throw new Error(t('Couldn\'t load saved state'))
      return store.persisted()
    })
    stateSavers.set(store, saver)
  }
  return saver
}

interface AppState extends PersistedState {
  loaded: boolean
  loadFailed: boolean
  status: AppStatus | null
  docker: SandboxStatus | null
  gen: {
    status: 'idle' | 'running' | 'done' | 'error'
    chars: number
    elapsed: number
    partial: PlanPreview | null
    error: string | null
    mode: 'plan' | 'refinePlan'
  }
  lessonGen: Record<string, { chars: number; elapsed: number; error: string | null; stage?: string; stageMsg?: string }>
}

export const useApp = defineStore('app', {
  state: (): AppState => ({
    ...emptyLearnerState(),
    loaded: false,
    loadFailed: false,
    status: null, // /api/status
    docker: null, // /api/sandbox/status
    gen: { status: 'idle', chars: 0, elapsed: 0, partial: null, error: null, mode: 'plan' },
    lessonGen: {}, // lessonId -> { chars, elapsed, error }
  }),

  getters: {
    allLessons(s): LessonLocation[] {
      if (!s.plan) return []
      return s.plan.modules.flatMap((m, mi) => m.lessons.map((l, li) => ({ ...l, moduleIndex: mi, lessonIndex: li, module: m })))
    },
    currentLesson(): LessonLocation | null {
      return this.allLessons.find((l) => l.status === 'current') || null
    },
    doneCount(): number {
      return this.allLessons.filter((l) => l.status === 'done').length
    },
    dueCards(s) {
      const now = Date.now()
      return s.flashcards.filter((card) => card.due <= now)
    },
    score(s) {
      const h = s.stats.history.slice(-40)
      if (!h.length) return 0
      return Math.round((h.reduce((a, x) => a + x.score, 0) / h.length) * 1000)
    },
    scoreDelta(s) {
      const h = s.stats.history
      if (h.length < 2) return 0
      const prev = h.slice(-41, -1)
      const cur = h.slice(-40)
      const avg = (entries: typeof h) => entries.reduce((sum, entry) => sum + entry.score, 0) / entries.length
      return Math.round((avg(cur) - avg(prev)) * 1000)
    },
    todayMinutes(s) {
      return Math.round((s.stats.daily[today()] || 0) / 60)
    },
    streakAlive(s) {
      const last = s.stats.lastActiveDay
      return !!last && dayDiff(last, today()) <= 1
    },
    activeProvider(s) {
      return s.status?.providers?.[s.settings.provider] || null
    },
  },

  actions: {
    load(): Promise<void> {
      if (this.loaded) return Promise.resolve()
      const current = pendingStateLoads.get(this)
      if (current) return current

      this.loadFailed = false
      const request = loadLearnerState().then((restored) => {
        this.$patch((state) => { Object.assign(state, restored, { loaded: true }) })
        void this.refreshStatus()
        this.$subscribe(() => this.scheduleSave(), { detached: true })
      }).catch((failure) => {
        this.loadFailed = true
        console.error(t('Couldn\'t load saved state'), failure)
      }).finally(() => pendingStateLoads.delete(this))

      pendingStateLoads.set(this, request)
      return request
    },

    persisted(): PersistedState {
      const { profile, plan, lessons, flashcards, weakSpots, stats, settings } = this.$state
      return { profile, plan, lessons, flashcards, weakSpots, stats, settings }
    },

    scheduleSave() {
      stateSaver(this).schedule()
    },

    flushSave() {
      return stateSaver(this).flush()
    },

    saveNow() {
      return stateSaver(this).saveNow()
    },

    async changeLocale(value: string) {
      const locale = normalizeLocale(value)
      const previous = this.settings.locale
      if (!locale || locale === previous) return
      this.settings.locale = locale
      try {
        await this.saveNow()
      } catch (error) {
        this.settings.locale = previous
        throw error
      }
    },

    /** Switch AI providers and recall the saved model and effort for the selected provider. */
    switchProvider(id: ProviderId) {
      const s = this.settings
      if (s.provider === id) return
      s.prefs = { ...(s.prefs || {}), [s.provider]: { model: s.model, effort: s.effort } }
      s.provider = id
      s.model = s.prefs[id]?.model || ''
      s.effort = s.prefs[id]?.effort || ''
    },

    async refreshStatus() {
      const providers = getJSON<AppStatus>('/api/status')
        .then((status) => { this.status = status })
        .catch(() => { this.status = { error: true, providers: {} } })
      await Promise.all([providers, this.refreshDockerStatus()])
    },

    refreshDockerStatus(): Promise<SandboxStatus> {
      const pending = dockerStatusRequests.get(this)
      if (pending) return pending
      const request = sandbox.status()
        .catch((): SandboxStatus => ({ available: false }))
        .then((status) => (this.docker = status))
        .finally(() => dockerStatusRequests.delete(this))
      dockerStatusRequests.set(this, request)
      return request
    },

    /** Select browser execution, a Docker container or review by the model. */
    runtimeFor(lang?: string): Runtime {
      const l = String(lang || '').toLowerCase()
      const dockerOk = !!(this.docker?.available && this.docker.envs?.[l])
      if (l === 'javascript' || l === 'typescript') return this.settings.jsRuntime === 'docker' && dockerOk ? 'docker' : 'browser'
      return dockerOk ? 'docker' : 'review'
    },

    /**
     * Whether opening this lesson should ask the learner to start Docker: it is not running and the
     * lesson's code exercises would run in it (a generated lesson's Docker tasks, or a code lesson
     * still to be generated in a language the browser cannot run).
     */
    lessonNeedsDocker(id: string) {
      if (this.docker?.available) return false
      if (this.projectRecipeForLesson(id)) return true
      if (this.lessonReady(id)) return this.lessons[id].exercises.some((e) => e.type === 'code' && usesSandbox(e.runtime))
      return this.lessonPrefersDocker(id)
    },

    projectRecipeForLesson(id: string) {
      return this.plan?.project && lessonHasCode(this.findLesson(id)?.kind) ? this.plan.project : undefined
    },

    lessonPrefersDocker(id: string) {
      if (!lessonHasCode(this.findLesson(id)?.kind)) return false
      if (this.plan?.project) return true
      const environment = sandboxEnvironment(this.plan)
      if (environment === 'javascript' || environment === 'typescript') return this.settings.jsRuntime === 'docker'
      return !!environment && (!this.docker?.envs || !!this.docker.envs[environment])
    },

    // ------------------------------------------------------------ plan

    async preparePlanEnvironment() {
      const plan = this.plan
      if (!this.allLessons.some((lesson) => lesson.status !== 'done' && this.lessonPrefersDocker(lesson.id))) return
      const environment = sandboxEnvironment(plan)
      if (!this.docker?.available) await this.refreshDockerStatus()
      if (this.plan !== plan || !this.docker?.available) return
      // The exercise will try on demand if background preparation fails.
      if (plan.project) await sandbox.prepareProject(plan.project, plan.createdAt).catch(() => {})
      else if (this.runtimeFor(environment) === 'docker') await sandbox.prepare(environment).catch(() => {})
    },

    async generatePlan(profile: Profile) {
      this.profile = profile
      return this.runPlanTask('plan', profile)
    },

    async refinePlan(feedback: string) {
      return this.runPlanTask('refinePlan', { ...this.profile, plan: this.plan, feedback })
    },

    async runPlanTask(task: 'plan' | 'refinePlan', payload: unknown) {
      if (this.gen.status === 'running') return
      const previous = task === 'refinePlan' ? this.plan : null
      this.gen = { status: 'running', chars: 0, elapsed: 0, partial: null, error: null, mode: task }
      const generation = this.gen
      try {
        const { parsePartialJson } = await import('../lib/partialJson.ts')
        if (this.gen !== generation) return
        const description = await ai<GeneratedPlan>(task, payload, {
          onProgress: ({ chars, elapsed, partial }) => {
            if (this.gen !== generation) return
            generation.chars = chars
            generation.elapsed = elapsed
            if (partial) {
              const parsed = parsePartialJson<PlanPreview>(partial)
              if (parsed) generation.partial = parsed
            }
          },
        })
        if (this.gen !== generation) return

        const revision = previous ? { plan: previous, lessons: this.lessons, weakSpots: this.weakSpots } : undefined
        const prepared = prepareStudyPlan(description, revision)
        this.$patch((state) => {
          state.plan = prepared.plan
          state.lessons = prepared.lessons
          state.weakSpots = prepared.weakSpots
          state.lessonGen = {}
        })
        generation.status = 'done'
        generation.partial = null
      } catch (err) {
        if (this.gen !== generation) return
        generation.status = 'error'
        generation.error = err.message
      }
    },

    findLesson(id: string) {
      return this.allLessons.find((l) => l.id === id) || null
    },

    // ------------------------------------------------------------ lessons

    lessonReady(id: string) {
      const c = this.lessons[id]
      if (!c?.exercises?.length) return false
      return c.format === LESSON_FORMAT || this.findLesson(id)?.status === 'done'
    },

    /** Verify the reference solution and starter code once per exercise. */
    async validateLesson(id: string, plan: Plan): Promise<CachedLesson> {
      const lesson = this.lessons[id]
      const exercisesToVerify = lesson.exercises.filter((exercise) => exercise.type === 'code' && !exercise.testsStatus
        && (!usesProjectPreview(exercise.runtime) || (!!window.thinklingProjectPreview && !!this.docker?.available)))
      if (!exercisesToVerify.length) return lesson

      this.lessonGen[id] = { chars: 0, elapsed: 0, error: null, ...(this.lessonGen[id] || {}), stage: 'validating' }
      const { verifyExercise } = await import('../lib/validate.ts')
      for (const exercise of exercisesToVerify) {
        if (this.plan !== plan) throw new Error(t('Lesson not found'))
        const verification = await verifyExercise(exercise, plan.language, {
          onStage: (stage, detail) => {
            if (this.plan === plan) Object.assign(this.lessonGen[id], { stage, stageMsg: detail || '' })
          },
        })
        if (this.plan !== plan) throw new Error(t('Lesson not found'))
        if (verification.patch) Object.assign(exercise, verification.patch)
        exercise.testsStatus = verification.status
        if (verification.total) exercise.testsTotal = verification.total
        if (verification.fixed) exercise.testsFixNote = verification.note || t('Tests repaired automatically.')
      }
      return lesson
    },

    ensureLesson(id: string, { background = false } = {}): Promise<CachedLesson> {
      const plan = this.plan
      const lesson = this.findLesson(id)
      if (!plan || !lesson) return Promise.reject(new Error(t('Lesson not found')))

      let requests = pendingLessonsByPlan.get(plan)
      if (!requests) {
        requests = new Map()
        pendingLessonsByPlan.set(plan, requests)
      }
      const pending = requests.get(id)
      if (pending) return pending

      const environment = sandboxEnvironment(plan)
      const cached = this.lessons[id]
      const recipe = this.projectRecipeForLesson(id)
      const recipeKey = recipe ? JSON.stringify(recipe) : undefined
      const completed = lesson.status === 'done'
      const needsProject = !completed && recipeKey && cached && cached.projectRecipe !== recipeKey
      const canUpgradeReview = !completed && cached?.runtime !== 'docker'
        && this.lessonPrefersDocker(id) && this.runtimeFor(environment) === 'docker'
        && cached?.exercises?.some((exercise) => exercise.type === 'code' && exercise.runtime === 'review')
      const canReuse = this.lessonReady(id) && !canUpgradeReview && !needsProject
      if (canReuse) {
        const needsVerification = cached.exercises.some((exercise) => exercise.type === 'code' && !exercise.testsStatus)
        if (completed || !needsVerification) return Promise.resolve(cached)
      }

      const load = canReuse
        ? this.validateLesson(id, plan)
        : this.generateLesson(lesson, plan, { environment, recipe, background })
      const request = load.then((content) => {
        if (this.plan === plan) delete this.lessonGen[id]
        return content
      }).catch((error: Error) => {
        const progress = this.lessonGen[id]
        if (this.plan === plan && progress) progress.error = error.message
        throw error
      }).finally(() => requests.delete(id))

      requests.set(id, request)
      return request
    },

    async generateLesson(lesson: LessonLocation, plan: Plan, { environment, recipe, background }: {
      environment: string
      recipe?: ProjectRecipe
      background: boolean
    }): Promise<CachedLesson> {
      const { id, kind, moduleIndex, lessonIndex } = lesson
      this.lessonGen[id] = { chars: 0, elapsed: 0, error: null }
      const prefetchedRuntime = background && this.lessonPrefersDocker(id) ? this.runtimeFor(environment) : null

      if (!this.docker?.available) await this.refreshStatus()
      if (this.plan !== plan) throw new Error(t('Lesson not found'))

      let runtime = prefetchedRuntime ?? this.runtimeFor(environment)
      let prepared: PreparedProject | undefined
      if (recipe) {
        if (!this.docker?.available) throw new Error(t('Docker isn\'t running.'))
        Object.assign(this.lessonGen[id], { stage: 'building', stageMsg: recipe.initializer })
        prepared = await sandbox.prepareProject(recipe, plan.createdAt)
        if (this.plan !== plan) throw new Error(t('Lesson not found'))
        Object.assign(this.lessonGen[id], { stage: undefined, stageMsg: undefined })
        runtime = projectRuntime(recipe)
      }

      const data = await ai<LessonContent>('lesson', {
        profile: this.profile, plan, moduleIndex, lessonIndex, weakSpots: this.weakSpots, runtime,
        ...(prepared && { project: prepared }),
      }, {
        onProgress: ({ chars, elapsed }) => {
          if (this.plan === plan) Object.assign(this.lessonGen[id], { chars, elapsed })
        },
      })
      const content = await prepareLessonContent(data, { id, kind, language: plan.language, runtime, environment, project: prepared })
      if (this.plan !== plan) throw new Error(t('Lesson not found'))

      this.lessons[id] = {
        ...content,
        generatedAt: Date.now(),
        format: LESSON_FORMAT,
        ...(runtime !== 'browser' && { runtime }),
        ...(recipe && { projectRecipe: JSON.stringify(recipe) }),
      }
      return this.validateLesson(id, plan)
    },

    regenerateLesson(id: string) {
      delete this.lessons[id]
      return this.ensureLesson(id)
    },

    /** Prefetch the next lesson in the background. */
    prefetchNext(afterId?: string) {
      const list = this.allLessons
      const idx = afterId ? list.findIndex((l) => l.id === afterId) : -1
      const next = afterId ? list.slice(idx + 1).find((l) => l.status !== 'done') : this.currentLesson
      if (!next || this.lessonReady(next.id)) return
      // Only opening the lesson can ask the learner to accept a fallback.
      const dockerReady = this.projectRecipeForLesson(next.id)
        ? this.docker?.available
        : this.runtimeFor(sandboxEnvironment(this.plan)) === 'docker'
      if (this.lessonPrefersDocker(next.id) && !dockerReady) return
      this.ensureLesson(next.id, { background: true }).catch(() => {})
    },

    completeLesson(lessonId: string, exerciseXp: number) {
      const plan = this.plan
      const location = this.findLesson(lessonId)
      if (!plan || !location) return

      const lesson = location.module.lessons[location.lessonIndex]
      const completion = calculateLessonCompletion(lesson.status, exerciseXp)

      lesson.status = 'done'
      updateLessonAvailability(plan)
      this.addXp(completion.totalXp)

      if (completion.isFirstCompletion) {
        const flashcards = this.lessons[lessonId]?.flashcards ?? []
        this.addFlashcards(flashcards, t('lesson: {0}', [lesson.title]))
      }

      this.touchStreak()
      this.prefetchNext(lessonId)
      return completion
    },

    // ------------------------------------------------------------ statystyki

    recordAnswer({ score, weakSpot }: { score: number; weakSpot?: string }) {
      this.stats.history.push({ t: Date.now(), score: Math.max(0, Math.min(1, score)) })
      if (this.stats.history.length > 400) this.stats.history.splice(0, this.stats.history.length - 400)
      if (weakSpot) this.addWeakSpot(weakSpot)
    },

    addWeakSpot(w: string) {
      const s = String(w).trim()
      if (!s) return
      this.weakSpots = [s, ...this.weakSpots.filter((x) => x.toLowerCase() !== s.toLowerCase())].slice(0, 8)
    },

    removeWeakSpot(w: string) {
      this.weakSpots = this.weakSpots.filter((x) => x !== w)
    },

    addXp(n: number) {
      this.stats.xp += n
    },

    addTime(seconds: number) {
      if (!seconds || seconds < 1) return
      const d = today()
      this.stats.daily[d] = (this.stats.daily[d] || 0) + Math.round(seconds)
    },

    touchStreak() {
      const d = today()
      const last = this.stats.lastActiveDay
      if (last === d) return
      this.stats.streak = last && dayDiff(last, d) === 1 ? this.stats.streak + 1 : 1
      this.stats.lastActiveDay = d
    },

    // ------------------------------------------------------------ flashcards

    addFlashcards(cards: FlashcardText[], source: string) {
      const savedPrompts = new Set(this.flashcards.map((card) => card.front.trim()))
      for (const card of cards || []) {
        const prompt = card?.front?.trim()
        if (!prompt || !card.back?.trim() || savedPrompts.has(prompt)) continue

        savedPrompts.add(prompt)
        this.flashcards.push(newCard({ front: card.front, back: card.back, source }))
      }
    },

    rateCard(cardId: string, rating: Rating) {
      const card = this.flashcards.find((item) => item.id === cardId)
      if (!card) return

      const review = reviewFlashcard(card, rating)
      Object.assign(card, review.cardUpdate)
      this.recordAnswer({ score: review.score })
      this.addXp(review.earnedXp)
      this.touchStreak()
      return review
    },

    deleteCard(id: string) {
      this.flashcards = this.flashcards.filter((c) => c.id !== id)
    },

    // ------------------------------------------------------------ reset

    resetPlan() {
      this.plan = null
      this.lessons = {}
      this.lessonGen = {}
      this.gen = { status: 'idle', chars: 0, elapsed: 0, partial: null, error: null, mode: 'plan' }
    },

    resetAll() {
      const settings = this.settings
      Object.assign(this, emptyLearnerState(), { settings })
      this.lessonGen = {}
      this.gen = { status: 'idle', chars: 0, elapsed: 0, partial: null, error: null, mode: 'plan' }
    },
  },
})
