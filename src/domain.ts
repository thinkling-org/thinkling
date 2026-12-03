export type ProviderId = 'claude' | 'codex'
export type LearningStyle = 'code' | 'balanced' | 'theory'
export type LessonKind = 'theory' | 'output' | 'code' | 'mixed' | 'design' | 'test'
export type LessonActivity = 'standard' | 'interactive' | 'dataset'
export type LessonStatus = 'locked' | 'current' | 'done'
export type ExerciseType = 'learn' | 'choice' | 'open' | 'code' | 'interactive'
export type ExerciseStage = 'learn' | 'practice' | 'check' | 'challenge'
import type { BrowserCheck } from './lib/project-checks.ts'
import type { ProjectRecipe } from './lib/project-recipe.ts'

export type Runtime = 'browser' | 'docker' | 'review' | 'project'
export type Rating = 'again' | 'hard' | 'good' | 'easy'
/** Subject area of a plan. It picks the sandbox image and the lesson rules; plans made before domains count as programming. */
export type PlanDomain = 'programming' | 'machine-learning'

export interface Profile {
  description: string
  minutesPerDay: number
  style: LearningStyle
  /** How the learner confirmed Claude's reading of the description before the plan was made. */
  brief?: PlanBrief
}

/** refresh: review something known; basics: learn from the ground up; skip: leave it out of the plan. */
export type BriefStatus = 'refresh' | 'basics' | 'skip'

export interface BriefItem {
  name: string
  status: BriefStatus
}

/** Claude's reading of a plan description (the "understand" task), before the learner corrects it. */
export interface PlanUnderstanding {
  level: string
  goal: string
  domain: PlanDomain
  technologies: BriefItem[]
  topics: BriefItem[]
  formats: string[]
  /** The goal has a date that matters (an interview, an exam) but the description gives none. */
  askDeadline: boolean
  /** What to add for a better plan; empty when the description is enough. */
  missing: string
  ready: boolean
}

/** The reading after the learner's corrections, sent with the plan request. */
export interface PlanBrief {
  level: string
  goal: string
  technologies: BriefItem[]
  topics: BriefItem[]
  formats: { label: string; on: boolean }[]
  /** Weeks until the deadline; null when there is none or the learner does not know. */
  deadlineWeeks: number | null
}

export interface LessonDescription {
  title: string
  kind: LessonKind
  focus: string
  /** Block ids the planner chose for the lesson. Absent in plans made before blocks were selectable. */
  blocks?: string[]
  /** The primary hands-on activity, when specified by the planner. */
  activity?: LessonActivity
}

export interface ModuleDescription {
  title: string
  week: number
  description: string
  lessons: LessonDescription[]
}

export interface PlanDescription {
  title: string
  summary: string
  goal: string
  level: string
  levelSummary: string
  language: string
  framework?: string
  project?: ProjectRecipe | null
  /** Missing in plans made before domains existed: programming. */
  domain?: PlanDomain
  durationWeeks: number
  weakSpots: string[]
  modules: ModuleDescription[]
}

export interface Lesson extends LessonDescription {
  id: string
  status: LessonStatus
}

export interface LessonModule extends Omit<ModuleDescription, 'lessons'> {
  id: string
  lessons: Lesson[]
}

export interface Plan extends Omit<PlanDescription, 'modules'> {
  createdAt: number
  modules: LessonModule[]
}

export type PlanPreview = Partial<Omit<PlanDescription, 'modules'>> & {
  modules?: (Omit<ModuleDescription, 'lessons'> & {
    lessons: (LessonDescription & Partial<Pick<Lesson, 'id' | 'status'>>)[]
  })[]
}

export interface LessonLocation extends Lesson {
  module: LessonModule
  moduleIndex: number
  lessonIndex: number
}

export interface WorkspaceFile {
  path: string
  content: string
}

export interface WorkspaceEntry {
  path: string
  dir: boolean
  size?: number
  mtime?: number
  skipped?: boolean
}

export interface Concept {
  term: string
  explanation: string
}

export interface ToolDescription {
  name: string
  description: string
}

export interface SyntaxExample {
  title: string
  code: string
  explanation: string
}

export interface LessonMastery {
  independent: number
  assisted: number
  total: number
}

export interface LessonIntro {
  summary?: string
  outcome?: string
  outcomes?: string[]
  relevance?: string
  focus?: string
  hero?: { text: string; label?: string; kind?: string }[]
}

export interface Exercise {
  id: string
  type: ExerciseType
  stage: ExerciseStage
  prompt: string
  title?: string
  code?: string
  codeLanguage?: string
  options?: string[]
  correctIndex?: number
  explanation?: string
  referenceAnswer?: string
  keyPoints?: string[]
  hint?: string
  hints?: string[]
  syntax?: SyntaxExample[]
  prerequisites?: Concept[]
  visualization?: Record<string, unknown>
  /** Interactive exercise: the task data of an exercise-capable block, tagged with its `type`. */
  interaction?: Record<string, unknown> | null
  comparison?: Record<string, unknown>
  requirements?: string[]
  toolbox?: ToolDescription[]
  example?: string
  expectedOutput?: string
  fileName?: string
  starterCode?: string
  tests?: string
  solution?: string
  files?: WorkspaceFile[]
  /** Shared input attached by the lesson authoring pipeline. Preserve it during test repair. */
  datasetFile?: string
  testFiles?: WorkspaceFile[]
  solutionFiles?: WorkspaceFile[]
  testCommand?: string
  browserChecks?: BrowserCheck[]
  runtime?: Runtime
  /** Docker sandbox image key when it differs from the code language, e.g. "python-ml". */
  environment?: string
  testsStatus?: string
  testsTotal?: number
  testsFixNote?: string
  warmup?: boolean
  trace?: CodeTrace
}

export interface CodeTrace {
  steps: TraceStep[]
  headline?: string
  mistake?: string
  takeaway?: string
}

export interface TraceStep {
  line?: number
  phase?: string
  title?: string
  note?: string
  skipped?: boolean
  say?: string
  why?: string
  output?: string[]
  memory?: { name: string; value: string; kind?: string; changed?: boolean }[]
}

export interface CodeIssue {
  line: number
  message: string
  severity?: string
  replacement?: string
  file?: string
}

export interface TestRun {
  results: { name: string; ok: boolean; error?: string; ms?: number }[]
  logs?: { level: string; text: string }[]
  compileError?: string
  output?: string
  timedOut?: boolean
  exitCode?: number
  /** What a machine learning run left behind (figures, logged metrics, shown tables). */
  artifacts?: RunArtifacts
}

/** Output of the `thinkling` Python helper and captured matplotlib figures. */
export interface RunArtifacts {
  /** PNG figures as data URLs, in the order they were shown. */
  figures: { name: string; src: string }[]
  /** Rows logged during training with thinkling.log(...), e.g. { epoch, loss, val_loss }. */
  training: Record<string, number>[]
  /** Final scores reported with thinkling.report(...), e.g. { r2: 0.87 }. */
  metrics: Record<string, number>
  /** Tables shown with thinkling.show(df): CSV text with a header row. */
  tables: { name: string; csv: string }[]
}

export type Verdict = 'correct' | 'almost' | 'wrong'

export interface Grade {
  score: number
  verdict?: Verdict
  feedback?: string
  good?: string
  missing?: string
  example?: string
  weakSpot?: string
  flashcard?: FlashcardText
}

export interface CodeReview extends Grade {
  passed: boolean
  summary: string
  issues: CodeIssue[]
}

export interface ExerciseResult {
  status: Verdict | 'practice' | 'error' | 'skipped' | 'unknown'
  data?: Partial<CodeReview>
  error?: string
  retry?: boolean
  assisted?: boolean
  solutionRevealed?: boolean
  /** The exercise needs an extension that is missing or turned off; it does not count toward the score. */
  unavailable?: boolean
}

export interface FlashcardText {
  front: string
  back: string
}

export interface Flashcard extends FlashcardText {
  id: string
  source: string
  created: number
  due: number
  interval: number
  ease: number
  reps: number
  lapses: number
}

export interface LessonContent {
  intro: LessonIntro
  exercises: Exercise[]
  flashcards: FlashcardText[]
}

export interface CachedLesson extends LessonContent {
  generatedAt: number
  format: number
  runtime?: Runtime
  projectRecipe?: string
}

export interface LessonGeneration {
  stage: 'checking' | 'building' | 'generating' | 'preparing' | 'validating' | 'fixing'
  stageMsg?: string
  elapsed: number
  error: string | null
}

export interface ProviderPreference {
  model: string
  effort: string
}

export interface Settings extends ProviderPreference {
  provider: ProviderId
  prefs: Partial<Record<ProviderId, ProviderPreference>>
  claudeBin: string
  codexBin: string
  sound: boolean
  volume: number
  jsRuntime: 'browser' | 'docker'
  setupDone: boolean
  locale: string
}

export interface PersistedState {
  profile: Profile | null
  plan: Plan | null
  lessons: Record<string, CachedLesson>
  flashcards: Flashcard[]
  weakSpots: string[]
  stats: {
    xp: number
    streak: number
    lastActiveDay: string | null
    history: { t: number; score: number }[]
    daily: Record<string, number>
  }
  settings: Settings
}

export interface ProviderStatus {
  id?: ProviderId
  available: boolean
  label?: string
  path?: string
  version?: string
}

export interface AppStatus {
  port?: number
  providers: Partial<Record<ProviderId, ProviderStatus>>
  features?: { dictation?: boolean }
  error?: boolean
}

export interface SandboxStatus {
  available: boolean
  envs?: Record<string, string>
  error?: string
  version?: string
}

export interface SetupJob {
  kind?: string
  status: 'running' | 'done' | 'error' | 'action-required'
  step?: string
  message?: string
  log: string[]
  error?: string | null
  progress?: { done: number; total: number; pct?: number; label?: string } | null
}

export interface SetupStatus {
  platform: string
  docker: {
    running: boolean
    installed: boolean
    version?: string
    endpoint?: string
    problem?: string
    help: {
      autoInstall?: boolean
      autoStart?: boolean
      install?: string[]
      start?: string[]
      permission?: string[]
      permissionHint?: string
      startHint?: string
      link?: string
    }
  }
  providers: Record<ProviderId, ProviderStatus & {
    auth?: { loggedIn: boolean | null; method?: string }
    install: string
    login: string
  }>
  dictation: { installed: boolean; python?: string; pythonTested: boolean; downloadMB: number }
  sandbox: Record<string, { label: string; ready: boolean }> | null
  jobs: Record<string, SetupJob>
}
