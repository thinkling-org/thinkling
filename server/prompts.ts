// Prompts and JSON schemas for each AI task.
// Schemas are strict (see src/blocks/schema.ts). Lesson visualizations come from the block catalog.

import { arr, bool, int, obj, str } from '../src/blocks/schema.ts'
import {
  blockCatalog, exerciseBlocks, interactionInstructions, interactionSchema, selectBlocks, visualizationInstructions, visualizationSchema,
} from '../src/blocks/catalog.ts'
import { availableBlockSpecs } from './plugins.ts'
import type { BlockSpec } from '../src/blocks/schema.ts'
import { envFor } from './sandbox.ts'
import { languageName } from '../src/lib/languages.ts'
import { PLAN_DOMAINS, planDomain, sandboxEnvironment } from '../src/lib/plan-domains.ts'
import { ACTIVITY_TYPES, DATASET_FILE, includePlannedActivity, plannedActivity } from './lesson-activities.ts'
import { BROWSER_CHECK_ACTIONS } from '../src/lib/project-checks.ts'
import { PROJECT_LESSON_CARDS } from '../src/lib/project-exercise.ts'
import { PROJECT_TOOLCHAINS, type PreparedProject, type ProjectRecipe } from '../src/lib/project-recipe.ts'
import type { CodeTrace, Exercise, ExerciseStage, LessonActivity, LessonKind, Plan, Profile, Runtime, TestRun, TraceStep, WorkspaceFile } from '../src/domain.ts'

const LANGUAGES = [
  'javascript', 'typescript', 'python', 'go', 'rust', 'java', 'csharp', 'cpp',
  'php', 'ruby', 'kotlin', 'swift', 'sql', 'other',
]
const LESSON_KINDS = ['theory', 'output', 'code', 'mixed', 'design', 'test']

export const SYSTEM_JSON = `You are Thinkling, a practical programming tutor. Adapt the depth of your explanations to the learner and the concept.
Write concise, technical explanations without filler or emoji. Format prose in Markdown with inline code and language-tagged code fences. Do not use tools.
Return only data that conforms to the supplied JSON schema.`

export const SYSTEM_CHAT = `You are Thinkling, a programming tutor. Adapt your explanation to what the learner knows about the concept.
Answer directly and concisely in Markdown, using language-tagged code fences. Help the learner produce an answer: diagnose one obstacle, explain only what is needed and invite one small next attempt. Ask at most one focused question at a time when it helps. Supply missing syntax with a tiny analogous example rather than demanding the learner guess unfamiliar notation. By default, offer a next step rather than the complete solution; provide the complete solution when the learner explicitly requests it. After showing a solution, invite them to solve a similar task with less help. Avoid emoji and stock openings such as "Great question." Do not use tools.`

export const SYSTEM_GRADE = `You are Thinkling, a programming tutor. Assess what the learner understood after a lesson and help them take the next step.
Keep feedback concise and use Markdown. Base your comments on what the learner actually wrote. Do not use tools.
Return only data that conforms to the supplied JSON schema.`

export function withResponseLanguage(system: string, locale: string) {
  return `${system}

Response language: ${languageName(locale)} (${locale}). Write all learner-facing prose, including titles, explanations, hints, feedback, flashcards and labels, in this language. The examples and supplied learner context may be in other languages. Keep JSON keys, schema enum values, programming syntax and identifiers unchanged. Preserve exact program output and any literals the tests require.`
}

// ---------------------------------------------------------------- plan

const planSchema = (blocks: readonly BlockSpec[]) => obj({
  title: str,
  summary: str,
  goal: str,
  level: str,
  levelSummary: str,
  language: { type: 'string', enum: LANGUAGES },
  framework: str,
  project: obj({
    toolchain: { type: 'string', enum: ['none', ...PROJECT_TOOLCHAINS] },
    initializer: str,
    version: str,
    options: arr(str),
    buildScript: str,
    outputDirectory: str,
  }),
  domain: { type: 'string', enum: PLAN_DOMAINS },
  durationWeeks: int,
  weakSpots: arr(str),
  modules: arr(
    obj({
      title: str,
      week: int,
      description: str,
      lessons: arr(
        obj({
          title: str,
          kind: { type: 'string', enum: LESSON_KINDS },
          focus: str,
          activity: { type: 'string', enum: ACTIVITY_TYPES },
          blocks: arr({ type: 'string', enum: blocks.map((block) => block.id) }),
        }),
      ),
    }),
  ),
})

const STYLE_LABEL = {
  code: 'more code and practical exercises, less theory',
  balanced: 'a balance of theory and practice',
  theory: 'more theory questions and explanations of how things work',
}

function planRules(blocks: readonly BlockSpec[]) {
  return `Plan rules:
- Field order matters for streaming to the UI. Emit "title", "summary", "goal", "level" and "levelSummary" first, then the remaining fields.
- "title": memorable, at most 6 words. "summary": 1–2 sentences. "goal": 1 sentence, at most 20 words.
- Assess the learner's level. Set "level" to one of "Junior", "Mid", "Senior", or "Lead", and "levelSummary" to 1–2 sentences about their main gaps.
- "weakSpots": up to 6 short topics reported by the learner or evident from their description. Use [] if there is no evidence.
- Group lessons around concrete milestones. Choose the number of modules and lessons from the goal, the learner's prior knowledge and daily time budget. Order prerequisites before the first task or assessment that needs them. "week" is a 1-based week number. Set a realistic "durationWeeks".
- Each lesson has a "kind":
  - "theory": a concept explained with an example, guided practice, and a check for understanding.
  - "output": demonstrate a mechanism, guide practice, then ask the learner to predict the behavior of similar code.
  - "code": demonstrate a technique, guide practice, then offer a small coding task.
  - "mixed": a concept with an example, guided practice, and an application.
  - "design": a design decision without code, such as architecture, load estimation, databases, caches, queues, rate limits, or fault tolerance. Use a diagram or simulation, guided practice, and a trade-off discussion.
  - "test": a module assessment. This is always the last lesson of each module.
- Choose "kind" based on the skill, not the plan's programming language. Use "code" and "output" only for reading or writing code, such as implementing a token bucket or an idempotent consumer. Use "design" or "theory" for estimation, architecture, trade-offs, and failure behavior, even if the learner requests coding tasks. Most lessons in a system design plan should use these two kinds.
- "focus": one sentence naming the mechanism the learner will understand or use and the observable result that demonstrates it.
- "activity": choose the main practice for the skill. Use "interactive" when the learner should solve a task in a gradable block; use "dataset" for hands-on CSV work in "code", "mixed" or "test" lessons. Use "standard" for questions, explanations and other code tasks. Vary activities by what the learner needs to do.
- "blocks": 0–2 relevant blocks from the catalog. For "interactive", include at least one gradable block: ${exerciseBlocks(blocks).map(({ id }) => id).join(', ')}. For "test", choose only blocks the learner can solve. Use [] when no block fits.
${blockCatalog(blocks)}
- Make lesson titles brief and specific (2–5 words).
- "language": the plan's main programming language for the editor and coding lessons.
- "framework": the actual framework name if it is a learning goal, otherwise "none". Begin in a working project and show how its main pieces fit together. Use a quick edit to orient the learner, then exercise a mechanism specific to the framework in the first lesson. For Vue, introduce a small single-file component with its template, script setup and scoped styles, then display a value from the script using interpolation. For a server framework, the equivalent could be tracing a request to a route and changing its response. Teach language prerequisites and brief refreshers where the project uses them.
- For a project curriculum, make each module add an identifiable behavior to the same project theme. Specify the feature the final check combines from already taught topics. Keep incidental setup and test instrumentation out of learning goals unless explicitly requested. Each exercise opens a prepared snapshot and automatic browser checks operate within one page load, so describe reloads or other unsupported interactions as manual demonstrations.
- "project": choose one official starter that can serve the entire course. For a framework installed through an npm create initializer with a static build, pick "npm". Supply its initializer name without the create- prefix, version ("latest" or a numeric version), an array of non-interactive CLI options, the npm build script name, and its relative output directory containing index.html. Example for Vue: initializer "vite", options ["--template","vue","--no-interactive"], buildScript "build", outputDirectory "dist".
- For a PHP project with a Packagist starter, pick "composer". Supply its vendor/package initializer and version (for example "laravel/laravel" and "latest"). Set options to [] and buildScript and outputDirectory to "". Exercises run PHP and local checks in the project directory.
- For a language course, a theory course, or a stack without one of these supported starter workflows, use toolchain "none", options [], and empty strings for the other project fields. Use "standard" activity for project work.
- "domain": "machine-learning" when the plan is mainly about machine learning: training and evaluating models, neural networks, data science modelling. Then set "language" to "python". Otherwise "programming".
- Machine learning plans pair intuition with code from the first module. Include an early "code" lesson where the learner loads and inspects a bundled CSV, with "activity": "dataset". If working with datasets is a main goal, put it first in new plans. Choose dataset practice for preprocessing or training and interactive practice for manipulating models or metrics when a block fits.
- Use seniority and experience to set the pace. Infer concept familiarity from the learner's own description. Draw examples from their known languages, tools, and work situations.
- For interview preparation, teach and practice first, then use the module assessment for an interview simulation. Include algorithms when they fit the stated goal.`
}

// ---------------------------------------------------------------- understand (before the plan)

const briefItems = arr(obj({ name: str, status: { type: 'string', enum: ['refresh', 'basics'] } }))
const understandSchema = obj({
  level: str,
  goal: str,
  domain: { type: 'string', enum: PLAN_DOMAINS },
  technologies: briefItems,
  topics: briefItems,
  formats: arr(str),
  askDeadline: bool,
  missing: str,
  ready: bool,
})

/** A quick reading of the description that the learner checks and corrects before the plan is made. */
export function understandTask({ description, minutesPerDay, style }: Profile) {
  return {
    schema: understandSchema,
    prompt: `Read a learner's description of what they want to learn and report how you understand it. The learner checks your reading and corrects it before a study plan is made, so report only what the description says or clearly implies.

## Learner description (in their own words)
${description}

## Preferences
- Time per day: ${minutesPerDay} min
- Learning style: ${STYLE_LABEL[style] || STYLE_LABEL.balanced}

## Fields
- "level": seniority and role in at most 3 words, e.g. "Senior frontend". "" when the description does not say.
- "goal": the purpose in 2–4 words, e.g. "Job interview", "Own project", "Better at work". "" when unclear.
- "domain": "machine-learning" when the learner mainly wants machine learning (training and evaluating models, neural networks); otherwise "programming".
- "technologies": up to 6 languages, frameworks or tools the learner works with or wants to learn, as short proper names ("Vue", "TypeScript"). "status": "basics" when they are new to it or say they are weak in it, otherwise "refresh".
- "topics": up to 8 concrete concepts to learn or review, 1–3 words each ("event loop", "closures"). "status": "refresh" when they want to review something they know, "basics" when it is new to them. Add at most 2 topics the goal clearly implies; invent nothing else.
- "formats": up to 4 short ways of learning the learner asked for ("examples from work", "interview questions", "coding tasks", "simulations"). [] when they asked for none.
- "askDeadline": true when the goal has a date that matters (an interview, an exam, a launch) and the description gives no time frame.
- "missing": one short question about the single most useful missing detail (what they work with, which topics, how experienced they are). "" when the description is enough for a good plan.
- "ready": true when there is enough for a useful plan: a goal, or at least one concrete topic or technology.
Text in [square brackets] is an unfilled template placeholder: take nothing from it, and when it hides something the plan needs, ask for it in "missing".
Write labels in the response language; keep technology names as they are.`,
  }
}

/** The reading the learner confirmed on the Start screen, for the planner. */
function briefSection(brief?: Profile['brief']) {
  if (!brief) return ''
  const status = { refresh: 'review', basics: 'from the basics', skip: 'skip, no lessons' }
  const list = (items: { name: string; status: string }[]) => items.map((item) => `${item.name} (${status[item.status] || 'review'})`).join(', ') || 'none'
  const on = brief.formats.filter((f) => f.on).map((f) => f.label)
  const off = brief.formats.filter((f) => !f.on).map((f) => f.label)
  return `
## The learner's confirmed reading of the description
The learner reviewed how you read their description and corrected it. Where it differs from your own reading, follow it.
- Level: ${brief.level || 'not stated'} · Goal: ${brief.goal || 'not stated'}
- Technologies: ${list(brief.technologies)}
- Topics: ${list(brief.topics)}
${on.length ? `- Wanted ways of learning: ${on.join(', ')}\n` : ''}${off.length ? `- Not wanted: ${off.join(', ')}\n` : ''}${brief.deadlineWeeks ? `- Deadline in ${brief.deadlineWeeks} week(s): "durationWeeks" must not exceed ${brief.deadlineWeeks}. Cover the most important topics first and keep the rest short.\n` : ''}Give "from the basics" items more lessons than "review" items. Plan no lessons for skipped items.
`
}

export function planTask({ description, minutesPerDay, style, brief }: Profile) {
  const blocks = availableBlockSpecs()
  return {
    schema: planSchema(blocks),
    prompt: `Create a personalized programming study plan made of short lessons arranged in a sequence of modules.

## Learner description (in their own words)
${description}
${briefSection(brief)}
## Preferences
- Time per day: ${minutesPerDay} min
- Learning style: ${STYLE_LABEL[style] || STYLE_LABEL.balanced}

${planRules(blocks)}`,
  }
}

export function refinePlanTask({ description, minutesPerDay, style, brief, plan, feedback }: Profile & { plan: Plan; feedback: string }) {
  const blocks = availableBlockSpecs()
  const slim = {
    ...plan,
    modules: plan.modules.map((m) => ({
      title: m.title,
      week: m.week,
      description: m.description,
      lessons: m.lessons.map((l) => ({ title: l.title, kind: l.kind, focus: l.focus, activity: l.activity, blocks: l.blocks, done: l.status === 'done' })),
    })),
  }
  return {
    schema: planSchema(blocks),
    prompt: `Revise the existing study plan using the learner's feedback. Keep lessons marked "done": true unchanged, with identical titles in the same order at the beginning of their module, unless the learner explicitly asks otherwise.

## Learner description
${description}
Time per day: ${minutesPerDay} min · Style: ${STYLE_LABEL[style] || STYLE_LABEL.balanced}
${briefSection(brief)}
## Current plan (JSON)
${JSON.stringify(slim, null, 1)}

## Learner feedback
${feedback}
Preserve the existing project setup when the learning technology stays the same.

${planRules(blocks)}
Return the complete revised plan.`,
  }
}

// ---------------------------------------------------------------- lesson

const enumString = <T extends string>(...values: T[]) => ({ type: 'string', enum: values })
const fileArr = arr(obj({ path: str, content: str }))
const vueChecks = arr(obj({
  name: str,
  steps: arr(obj({ action: enumString(...BROWSER_CHECK_ACTIONS), selector: str, value: str })),
}))

function exerciseSchemas(blocks: readonly BlockSpec[], kind: LessonKind, runtime: Runtime | undefined, activity: LessonActivity) {
  const assessment = kind === 'test'
  const practiceOrCheck: ExerciseStage[] = assessment ? ['check'] : ['practice', 'check']
  const item = (type: Exercise['type'], stages: ExerciseStage[], fields: Record<string, unknown>) =>
    obj({ type: enumString(type), stage: enumString(...stages), prompt: str, ...fields })
  const snippet = { code: str, codeLanguage: str }
  const feedback = { explanation: str, hints: arr(str) }
  const variants = [
    item('choice', assessment ? practiceOrCheck : [...practiceOrCheck, 'challenge'], {
      ...snippet, options: arr(str), correctIndex: int, ...feedback,
    }),
    item('open', practiceOrCheck, { ...snippet, referenceAnswer: str, keyPoints: arr(str), ...feedback }),
  ]
  if (!assessment) variants.unshift(item('learn', ['learn'], {
    title: str, ...snippet, explanation: str, keyPoints: arr(str),
    prerequisites: arr(obj({ term: str, explanation: str })),
    ...(blocks.length && { visualization: visualizationSchema(blocks) }),
  }))
  if (kind !== 'design') variants.push(item('code', practiceOrCheck, {
    title: str, codeLanguage: str, requirements: arr(str), expectedOutput: str, fileName: str, ...feedback,
    syntax: arr(obj({ title: str, code: str, explanation: str })),
    ...(activity === 'dataset' && { usesDataset: bool }),
    ...(runtime === 'vue' || runtime === 'project'
      ? { files: fileArr, solutionFiles: fileArr, browserChecks: vueChecks }
      : runtime === 'docker'
      ? { files: fileArr, testFiles: fileArr, solutionFiles: fileArr, testCommand: str }
      : { starterCode: str, tests: str, solution: str }),
  }))
  if (exerciseBlocks(blocks).length) variants.push(item('interactive', practiceOrCheck, {
    interaction: interactionSchema(blocks), ...feedback,
  }))
  return variants
}

function lessonSchema(blocks: readonly BlockSpec[], kind: LessonKind, runtime: Runtime | undefined, activity: LessonActivity) {
  const cards = exerciseSchemas(blocks, kind, runtime, activity)
  const interactive = activity === 'interactive' && cards.find(({ properties }) => properties.type.enum[0] === 'interactive')
  return obj({
    intro: obj({
      summary: str,
      outcomes: arr(str),
      relevance: str,
      focus: str,
      hero: arr(obj({ text: str, label: str, kind: { type: 'string', enum: ['input', 'operation', 'value', 'result', 'symbol'] } })),
    }),
    ...(activity === 'dataset' && { datasetCsv: str }),
    ...(interactive && { activityCard: obj({ ...interactive.properties, stage: enumString(kind === 'test' ? 'check' : 'practice') }) }),
    exercises: arr({ anyOf: interactive ? cards.filter((card) => card !== interactive) : cards }),
    flashcards: arr(obj({ front: str, back: str })),
  })
}

const CHECK_BY_KIND = {
  theory: 'one "open" or "choice" that checks understanding of the mechanism',
  output: 'one "choice" asking the learner to predict the behavior of similar code',
  code: 'one short "code" exercise applying the demonstrated technique',
  mixed: 'one short "code" or "open" applying the demonstrated technique. Use "code" if the solution is code, or "open" for calculations and design decisions',
  design: 'one "open" asking for a design decision in a new, concrete scenario and a justification of the trade-offs, with numbers when appropriate. Include one "keyPoints" criterion per decision or trade-off',
}

const RUNNABLE = ['javascript', 'typescript']

function codeRules(lang: string, runtime?: Runtime, environment = lang, project?: ProjectRecipe) {
  if (runtime === 'project') return `
- This is a runnable project. Use actual framework source files and visible changes in its output.
- "files": complete contents of just the starter files that differ from the supplied project. "fileName": exact learner-editable path from "files". "solutionFiles": complete contents of the changed solution files. Keep the starter manifest, lockfile, build script and installed dependencies intact. Source must build offline and any assets must be local.
- "browserChecks": 2–4 deterministic browser checks. Each { name, steps } starts on a fresh page with cleared storage. Use click, fill, submit, expectText, expectValue, expectCount and expectVisible. There is no reload step. Prefer semantic selectors or stable selectors already in the project. Supply any test hooks in the starter. Assert the behavior in the learning goal and use expectVisible when visibility matters. Use an empty value for click, submit and expectVisible. Every check needs an assertion. Compile both versions; the starter fails at least one assertion and the reference passes all checks.`
  if (project?.toolchain === 'composer' && runtime === 'docker') return `
- Use the real PHP starter and its installed Composer dependencies in /workspace. Base the exercise on framework behavior such as resolving a route, rendering a view, validating input, or returning a response.
- "files": complete contents of only the changed starter files. "fileName": exact learner-editable path from "files". "solutionFiles": complete contents of only the changed solution files. Keep the Composer manifest and lockfile intact. Use local or in-memory test data and supply any configuration the exercise needs.
- "testFiles": a small PHP harness under tests/ (for example bootstrap the app and send a request through its HTTP kernel). "testCommand": one command such as php tests/check.php. Print PASS <name> or FAIL <name> :: <reason> for each check; exit 0 only when all pass. Starter files must run and fail at least one check; the reference must pass all checks.`
  if (runtime === 'vue') return `
- All code tasks run in an offline Vue 3 + Vite project with Vue Router and Pinia installed. Use real Single-File Components, Composition API and <script setup>.
- "files": include src/App.vue as a complete, compiling component and any other needed source files under src/ (for example src/components/Item.vue or src/composables/useItems.js). Thinkling supplies package.json, vite.config.mjs, index.html and a default src/main.js mounting App.vue. Include your own src/main.js if a router or Pinia needs to be installed. Use JavaScript or TypeScript as appropriate. Omit external requests and CDN assets.
- "fileName": the exact path to the main learner-editable file. "solutionFiles": complete contents of only the changed or added source files.
- "browserChecks": 2–4 deterministic browser checks. Each { name, steps } starts on a fresh page. Each step has action, selector (CSS), and value (string). Use click for buttons, fill for form controls, submit for a form, expectText for exact text with whitespace collapsed, expectValue for the input value, expectCount for the match count as a string, and expectVisible for visibility. For click, submit and expectVisible use an empty value. Use stable data attributes in the starter and solution. Every check needs an assertion. The starter must compile and fail at least one assertion. The solution must pass.
- Use a visible change from the first practice card that involves code. Prefer local interactions and CSS selectors over timers, files downloaded from the network and dependencies outside the supplied set.`
  if (runtime === 'docker') {
    const env = envFor(environment)
    return `
- Docker runs offline in /workspace (${env?.label || lang}).
- "files": 1–3 small starter files with relative paths. "fileName" selects the main editable file. "solutionFiles" replaces the changed files and adds explicitly required learner-created files. Supply project configuration unless initializing it is the task. Put build output under /tmp.
- "testFiles": a minimal harness under tests/, with 3–6 fast deterministic tests. Print PASS <name> or FAIL <name> :: <reason> per test, reporting every failure when possible. Exit 0 only if all pass. "testCommand": one Bash command, e.g. \`${env?.testExample || 'bash tests/run.sh'}\`.
${env?.codeInstructions ?? '- Use only the language standard library.'}`
  }
  if (!RUNNABLE.includes(lang) || runtime === 'review') {
    return '- AI reviews the code without executing it. In "tests" list 3–5 input → result cases in Markdown.'
  }
  return `
- Browser starter: ordinary declarations with TODOs, no import/export/require. Tests use plain JS even for TypeScript: test(name, fn), expect(x).toBe/toEqual/toBeTruthy/toBeFalsy/toContain/toHaveLength/toBeCloseTo/toBeGreaterThan/toBeLessThan/toBeInstanceOf/toThrow, .not, sleep(ms), mockFn(impl?) with .calls and .contexts.
- Write 3–6 deterministic tests under 2 seconds total, with short timers. Avoid DOM, network and imports. The reference solution must pass.`
}

const LEGACY_LESSON_BLOCKS: Record<LessonKind, readonly string[]> = {
  theory: ['step-trace', 'step-ordering'],
  output: ['step-trace', 'state-inspector'],
  code: ['code-comparison', 'code-definitions'],
  mixed: ['code-comparison', 'step-ordering'],
  design: ['system-sim', 'diagnosis'],
  test: [],
}
// Leave space for CLI flags and Windows argument escaping.
const LESSON_SCHEMA_ARG_LIMIT = 24_000

function clip(text: string | undefined, limit: number) {
  const value = text?.trim() || ''
  return value.length > limit ? `${value.slice(0, limit - 1)}…` : value
}

export function lessonTask({ profile, plan, moduleIndex, lessonIndex, weakSpots, runtime, project }: {
  profile: Profile
  plan: Plan
  moduleIndex: number
  lessonIndex: number
  weakSpots?: string[]
  runtime?: Runtime
  project?: PreparedProject
}) {
  const mod = plan.modules[moduleIndex]
  const lesson = mod.lessons[lessonIndex]
  const lang = plan.language || 'javascript'
  const domain = planDomain(plan)
  const assessment = lesson.kind === 'test'
  const projectLesson = !!project || runtime === 'vue' || runtime === 'project'
  const guidedProject = projectLesson && (lesson.kind === 'code' || lesson.kind === 'mixed')
  const design = lesson.kind === 'design'
  const fallback = domain === 'machine-learning' && !assessment
    ? ['linear-regression', 'gradient-descent']
    : LEGACY_LESSON_BLOCKS[lesson.kind]
  const selected = Array.isArray(lesson.blocks) ? lesson.blocks : fallback || []
  // An empty selection needs no plugin discovery. Keep the planner's two-block budget.
  const available = selected.length ? selectBlocks(selected, availableBlockSpecs()) : []
  const blocks: BlockSpec[] = []
  for (const block of available) {
    const selectedBlocks = [...blocks, block]
    const candidate = lessonSchema(selectedBlocks, lesson.kind, runtime, plannedActivity(lesson, runtime, selectedBlocks))
    if (JSON.stringify(JSON.stringify(candidate)).length <= LESSON_SCHEMA_ARG_LIMIT) blocks.push(block)
    if (blocks.length === 2) break
  }
  const interactive = exerciseBlocks(blocks).length > 0
  const activity = plannedActivity(lesson, runtime, blocks)
  const activityStage = assessment ? 'check' : 'practice'
  const activityRules = activity === 'interactive'
    ? `\n- Put the main "${activityStage}" task in "activityCard" as an "interactive" card. It counts toward the sequence below. Put the remaining cards in "exercises".\n`
    : activity === 'dataset'
      ? `\n- Put the shared CSV in "datasetCsv" once, with a header and 2–60 data rows. On every code card, set "usesDataset" to true if its reference solution reads "${DATASET_FILE}", otherwise false. At least one "${activityStage}" card must use it. Name the file in those cards and omit it from file arrays.\n`
      : ''
  const productive = design
    ? interactive ? '"open" or "interactive"' : '"open"'
    : interactive ? '"open", "code" or "interactive"' : '"open" or "code"'
  const visualization = !assessment && blocks.length
    ? `\n- A learn card may use a "visualization" matching the mechanism, otherwise null.\n${visualizationInstructions(blocks)}`
    : ''
  const interaction = interactive
    ? `\n- "interactive": the learner does the task inside a block. State the goal in 1–2 sentences and provide the grading data in "interaction".\n${interactionInstructions(blocks)}`
    : ''
  const completed = (assessment ? [mod] : plan.modules.slice(0, moduleIndex + 1))
    .flatMap((m) => m.lessons.slice(0, m === mod ? lessonIndex : undefined).filter((l) => l.status === 'done'))
  const earlier = completed.slice(assessment ? -8 : -4).map((l) => clip(l.focus || l.title, 120)).filter(Boolean)
  const upcoming = guidedProject ? mod.lessons.slice(lessonIndex + 1, lessonIndex + 3).map((l) => clip(l.focus || l.title, 120)).filter(Boolean) : []
  const gaps = (weakSpots || []).slice(0, 4).map((spot) => clip(spot, 100)).filter(Boolean)
  const sequence = assessment
    ? projectLesson
      ? 'Use 2–4 checks on skills already taught in this module. Include a runnable coding task that brings those skills together in one feature. Use any other checks for distinct decisions or misconceptions.'
      : 'Use 4–6 check exercises on completed topics in this module. Mix the available exercise types to match the skill. Use code only for coding skills.'
    : guidedProject
      ? `Use ${PROJECT_LESSON_CARDS.min}–${PROJECT_LESSON_CARDS.max} cards in order:
1. A worked example showing how the framework mechanism produces an observable result.
2. At least ${PROJECT_LESSON_CARDS.minPractice} guided coding tasks in the running project. First complete a small part, then adapt it to a new case.
3. An independent runnable coding check that applies the same mechanism to a different case.
Use the shortest sequence that teaches the skill. Add a prediction or explanation only when it addresses a different misconception.`
      : `Use 7–9 cards in order:
1. One or two learn cards with a worked example and the syntax needed to reproduce it.
2. At least three practice cards, usually four. Predict, complete one gap, modify and explain. Include at least one productive task (${productive}).
3. One or two checks on the same mechanism with less scaffolding: ${CHECK_BY_KIND[lesson.kind] || CHECK_BY_KIND.mixed}. Use familiar syntax.
4. Optional final choice challenge on a demonstrated mechanism.
${design ? 'Use decisions, predictions, estimates and explanations.' : 'A coding check needs two preceding coding practice cards, first a tiny completion, then a small modification.'}`
  const projectTeaching = projectLesson
    ? `\n## Teaching in the project
- Center the explanation, practice, quiz and independent check on the framework behavior in the lesson focus. A static content edit can orient the learner in the first example. Then show what the framework contributes to the result, such as a script value rendered by a Vue template or a route mapped to a server response.
- A "learn" card is a read-only worked example. Introduce what to look at in the displayed snippet, explain how it works, and state what it would produce. Give the learner enough context to read the example on this screen. Do not ask them to open, edit or save files, enter commands, or operate the preview on a knowledge card.
- Each "code" card opens a separate workspace in the editor with the earlier features the task needs. Put instructions for editing and running the project on these cards only. Build each starter so the learner can begin at the stated task without copying the previous example.
- Keep test IDs, selectors, fixture names and test harness details out of learner-facing prompts, requirements, quiz answers and flashcards unless they are an explicit learning goal. Describe the effect the learner should see.
- Leave build status and test verification status to the app. ${runtime === 'project' || runtime === 'vue' ? 'On code cards, use the Build preview action when the learner needs to see an edit. Saving alone does not rebuild the preview.' : 'On code cards, use the actual run or test command when directing the learner to verify a result.'}
`
    : ''
  const starterContext = project
    ? `\nProject starter (${plan.framework || plan.project?.initializer}):\nPaths: ${project.files.slice(0, 100).map(({ path }) => path).join(', ')}\n${fmtFiles(project.files
      .filter(({ path, content }) => content.length <= 3000 && /^(package\.json|composer\.json|bootstrap\/app\.php|routes\/web\.php|src\/(?:App|main)\.[\w]+)$/.test(path)).slice(0, 6))}`
    : ''

  return {
    schema: lessonSchema(blocks, lesson.kind, runtime, activity),
    ...(activity !== 'standard' && { decode: (data: unknown) => includePlannedActivity(data, { activity, blocks, assessment, runtime }) }),
    prompt: `Prepare one short lesson.

## Sequence
${sequence}${activityRules}

## Introduction and teaching
- "summary": 1–2 sentences introducing a practical problem. "outcomes": ${guidedProject ? '1–3 short skills actually taught in the cards' : '3 short skills'} in the form used after “learn to”. "relevance": link to the learner's goal. "focus": what to watch without revealing the answer.
- "hero": 3–6 short literal values or operations in left-to-right order, or []. Use very short labels, empty for symbols.
- Use the learner's stated experience. Explain unfamiliar concepts at first use regardless of seniority. Use "prerequisites" for terms needing a brief explanation and a simpler example.
- Use small, distinct practice variants, with an explanation and 2–3 progressive hints for practice and checks. Keep reminders usable in checks. Save subtleties for a challenge.
${domain === 'machine-learning' ? '- Show how a change affects a metric or errors. Explain new metrics and hyperparameters with concrete values. Use deterministic scikit-learn workflows.\n' : ''}${projectTeaching}

## Cards
Follow the schema for each card type. Use an empty string or array for inapplicable fields that exist in that type.
${assessment ? '' : `- "learn": name one concept. Explain the problem, mechanism and what to watch in up to 70 words. Give up to ${guidedProject ? 14 : 8} lines of example code where useful, a brief explanation and 2–3 key points.\n`}- "choice": 3–4 options, zero-based "correctIndex" and a brief explanation. For output questions use exact output and plausible mistakes.
- "open": one question, a concise reference answer and a key point per criterion.
${design ? '' : `- "code": ${guidedProject ? '1–3 requirements tied to the learning goal' : '3–5 requirements'}. State exact output only if required. Give one analogous syntax reminder per concept, a concise scaffold and a complete reference solution. The starter must fail a test and the reference must pass all tests. Use consistent identifiers.
${codeRules(lang, runtime, sandboxEnvironment(plan), project ? plan.project : undefined)}\n`}${visualization}${interaction}
- Give 2–4 concise flashcards for the key concepts.

## Context
Learner: ${clip(profile.description, 2000)}
Level: ${clip(plan.level, 60)} — ${clip(plan.levelSummary, 220)}
Daily time: ${profile.minutesPerDay} min. Style: ${STYLE_LABEL[profile.style] || STYLE_LABEL.balanced}
Goal: ${clip(plan.goal, 240)}
${gaps.length ? `Gaps: ${gaps.join('; ')}\n` : ''}Module: ${clip(mod.title, 100)} — ${clip(mod.description, 220)}
Lesson: ${clip(lesson.title, 100)} (${lesson.kind}, ${lang}). Focus: ${clip(lesson.focus, 240)}
${earlier.length ? `Completed topics: ${earlier.join('; ')}\n` : ''}${upcoming.length ? `Upcoming topics to leave for later lessons: ${upcoming.join('; ')}\n` : ''}${starterContext}`.trimEnd(),
  }
}

// ---------------------------------------------------------------- test repair

const fixTestsSchema = obj({ tests: str, solution: str, starterCode: str, note: str })

function fmtRun(run?: TestRun | null) {
  if (!run) return '(not run)'
  if (run.compileError) {
    const message = run.compileError.trim()
    return `Execution error: ${message.length > 1200 ? `${clip(message, 600)}\n${message.slice(-600)}` : message}`
  }
  if (!run.results.length) return run.timedOut ? '(timed out)' : '(no tests)'
  const failures = run.results.filter((result) => !result.ok)
  const tests = [...failures.slice(0, 6), ...run.results.filter((result) => result.ok).slice(0, 6 - Math.min(failures.length, 6))]
  const details = tests.map(({ ok, name, error }) => `${ok ? 'PASS' : 'FAIL'} ${clip(name, 100)}${error ? ` — ${clip(error, 250)}` : ''}`)
  return [`${run.results.length - failures.length}/${run.results.length} passed.`, ...details].join('\n')
}

const fixSandboxSchema = obj({ files: fileArr, testFiles: fileArr, solutionFiles: fileArr, testCommand: str, note: str })

function fmtFiles(list?: WorkspaceFile[]) {
  return (list || []).map((f) => `### ${f.path}\n\`\`\`\n${f.content}\n\`\`\``).join('\n\n') || '(none)'
}

export function fixTestsTask({ exercise, language, solutionRun, starterRun, runtime }: {
  exercise: Exercise
  language?: string
  solutionRun?: TestRun
  starterRun?: TestRun
  runtime?: Runtime
}) {
  const lang = language || exercise.codeLanguage || 'javascript'
  if (runtime === 'vue' || runtime === 'project') {
    const vue = runtime === 'vue'
    return {
      schema: obj({ files: fileArr, solutionFiles: fileArr, browserChecks: vueChecks, note: str }),
      prompt: `Repair this project exercise using the actual Chromium test output. Preserve requirements and make the starter compile while failing a check. Make the reference solution pass all checks.

${exercise.prompt}
${(exercise.requirements || []).join('\n')}

Starter source files:
${fmtFiles(exercise.files?.filter(({ path }) => vue ? path.startsWith('src/') : path === exercise.fileName))}
Solution changes:
${fmtFiles(exercise.solutionFiles)}
Browser checks: ${JSON.stringify(exercise.browserChecks)}
Starter run: ${fmtRun(starterRun)}
Solution run: ${fmtRun(solutionRun)}
Return corrected source files, solution changes and browser checks.
${codeRules(lang, runtime)}`,
    }
  }
  if (runtime === 'docker') {
    return {
      schema: fixSandboxSchema,
      prompt: `Automatic verification in a real Docker container found a problem. The reference solution must pass all tests and the starter files must fail at least one.

## Exercise: ${exercise.title}
${exercise.prompt}

## Requirements (preserve these when repairing tests)
${(exercise.requirements || []).map((requirement) => `- ${requirement}`).join('\n')}
${exercise.expectedOutput ? `\n## Expected output (exact)\n\`\`\`\n${exercise.expectedOutput}\n\`\`\`` : ''}

## testCommand
\`${exercise.testCommand}\`

## files (starter)
${fmtFiles(exercise.files)}

## solutionFiles
${fmtFiles(exercise.solutionFiles)}

## testFiles
${fmtFiles(exercise.testFiles)}

## Results: solutionFiles + testFiles
${fmtRun(solutionRun)}

## Results: files + testFiles
${fmtRun(starterRun)}

## Repair
Find and fix the cause, such as a compile error, incorrect path or command, wrong expected value, missing PASS/FAIL output, or an unavailable dependency. Preserve the explicit requirements, including any required module path. The container has no network. Return complete "files", "testFiles", "solutionFiles" and "testCommand". In "note", summarize the fix in one sentence.
${exercise.datasetFile ? `Keep the attached "${exercise.datasetFile}" unchanged. It is restored automatically, so omit it from output file arrays.\n` : ''}
${codeRules(lang, 'docker', exercise.environment || lang, envFor(exercise.environment)?.project)}`,
    }
  }
  return {
    schema: fixTestsSchema,
    prompt: `Automatic verification found a problem. The reference solution must pass all tests and the starter code must fail at least one.

## Exercise: ${exercise.title}
${exercise.prompt}
Requirements:
${(exercise.requirements || []).map((r) => `- ${r}`).join('\n')}
${exercise.expectedOutput ? `\nExpected output (exact):\n\`\`\`\n${exercise.expectedOutput}\n\`\`\`` : ''}

## starterCode
\`\`\`${lang}
${exercise.starterCode}
\`\`\`

## solution
\`\`\`${lang}
${exercise.solution}
\`\`\`

## tests
\`\`\`js
${exercise.tests}
\`\`\`

## Results: solution
${fmtRun(solutionRun)}

## Results: starterCode
${fmtRun(starterRun)}

## Repair
Determine whether the tests are wrong (e.g. wrong expected value, nondeterminism, short timer, unavailable API) or the reference solution is wrong. Fix the cause and preserve the task's intent and starter identifiers. Return complete "tests", "solution" and "starterCode", leaving valid fields intact. In "note", summarize the fix in one sentence.

${codeRules(lang)}`,
  }
}

// ---------------------------------------------------------------- open-answer grading

const gradeSchema = obj({
  score: int,
  verdict: { type: 'string', enum: ['correct', 'almost', 'wrong'] },
  headline: str,
  points: arr(obj({ kind: { type: 'string', enum: ['good', 'bad', 'tip'] }, text: str })),
  modelAnswer: str,
  weakSpot: str,
  flashcard: obj({ front: str, back: str }),
})

export function gradeOpenTask({ exercise, answer, level }: { exercise: Exercise; answer: string; level?: string }) {
  return {
    schema: gradeSchema,
    prompt: `Grade the learner's answer after the lesson. Their level (${level || 'not specified'}) determines how to explain the feedback. Apply the same grading scale at all levels.

## Question
${exercise.prompt}
${exercise.code ? `\n\`\`\`${exercise.codeLanguage || ''}\n${exercise.code}\n\`\`\`\n` : ''}
## Reference answer
${exercise.referenceAnswer || '(none)'}

## Grading guidance
${(exercise.keyPoints || []).map((k) => `- ${k}`).join('\n') || '(grade from the question)'}

## Learner answer
${answer || '(no answer)'}

## Grading rules
${exercise.stage === 'practice' ? '- This is guided, ungraded practice. Keep feedback gentle and focused on one next action. The score is internal feedback, not a lesson grade. Suggest a small next attempt and do not introduce additional requirements.\n' : ''}
- Identify the explicit requirements of the question. Use the reference and guidance as aids. Count different phrasings of one mechanism as one criterion. Details outside the question are optional.
- Accept answers in the learner's own words, equivalent code, and clear implications. Repeating operation names or prior values does not earn separate points.
- Weight requirements by importance. Give credit for a correct approach without exact syntax. If the question explicitly requests a declaration or code, distinguish a syntax omission from skipping the entire requirement.
- Assess meaning. Deduct for substantive errors or explicit omissions, and count each gap only once. Use "tip" for optional refinements without score deductions.
- Score 9–10 for all essential requirements addressed, 8 for the right mechanism with a small omission, 5–7 for partial understanding with a substantive gap, and 0–4 for mostly incorrect or missing reasoning. Use the upper part of 5–7 when the main mechanism is clear and one significant point is missing.

## Format
- "score": 0–10. "verdict": "correct" (8–10), "almost" (5–7), "wrong" (0–4).
- "headline": one short sentence describing what was understood or needs work.
- "points": 1–3 distinct points. Use "good" for a correct explanation, "bad" for a specific error or gap with a correction, and "tip" for an optional refinement. Avoid duplicate or contradictory points.
- "modelAnswer": a concise reference answer in Markdown.
- "weakSpot": a short topic (1–3 words) for a significant gap, or "".
- "flashcard": create one for a specific understanding gap when the verdict is "almost" or "wrong". Otherwise use empty strings for both fields.`,
  }
}

// ---------------------------------------------------------------- code review

const reviewSchema = obj({
  passed: bool,
  score: int,
  headline: str,
  summary: str,
  issues: arr(
    obj({
      file: str,
      line: int,
      severity: { type: 'string', enum: ['error', 'warning', 'info'] },
      message: str,
      replacement: str,
    }),
  ),
  weakSpot: str,
  flashcard: obj({ front: str, back: str }),
})

export function reviewCodeTask({ exercise, code, files, testResults, level }: {
  exercise: Exercise
  code?: string
  files?: WorkspaceFile[]
  testResults?: TestRun | null
  level?: string
}) {
  const num = (src) =>
    String(src || '')
      .split('\n')
      .map((l, i) => `${String(i + 1).padStart(3, ' ')} | ${l}`)
      .join('\n')
  const numbered = files?.length
    ? files.map((f) => `=== ${f.path} ===\n${num(f.content)}`).join('\n\n')
    : num(code)
  const testsText = files?.length ? fmtFiles(exercise.testFiles) : exercise.tests
  const tr = testResults
    ? fmtRun(testResults)
    : 'Tests were not run automatically. Evaluate correctness against the provided cases.'
  return {
    schema: reviewSchema,
    prompt: `Review the learner's solution as an experienced reviewer (learner level: ${level || 'senior'}).

## Exercise: ${exercise.title}
${exercise.prompt}

Requirements:
${(exercise.requirements || []).map((r) => `- ${r}`).join('\n')}
${exercise.expectedOutput ? `\nExpected output (exact):\n\`\`\`\n${exercise.expectedOutput}\n\`\`\`` : ''}

Tests:
${testsText}

## Test results
${tr}

## Learner code (line numbers included)
\`\`\`
${numbered}
\`\`\`

## Format
- "passed": true only if the requirements are satisfied. If tests ran and any failed, use false.
${exercise.stage === 'practice' ? '- This is a small ungraded practice attempt. Review only its stated requirement, give one concrete next step, and encourage a retry. Do not treat the unfinished surrounding learning sequence as missing requirements.\n' : ''}
- "score": 0–10.
- "headline": one short sentence for the footer.
- "summary": 2–4 sentences of Markdown feedback.
- Guide the learner toward a fix by pointing to the error, mechanism and next step. Omit the complete solution, which the app shows separately. For nearly unchanged starter code, give 1–2 starting hints instead of listing every omission.
- "issues": 0–5 comments pinned to numbered lines. "file" is the path from the "=== … ===" header, or "" for a single code snippet. "message" names the concrete issue, for example "this is lost here because …". Provide "replacement" only if the fix fits the same line, including its indentation. Otherwise use "".
- "weakSpot": a short topic name or "".
- "flashcard": if "passed" is false, reinforce the key lesson of the mistake. Otherwise use "" in both fields.`,
  }
}

// ---------------------------------------------------------------- explanations and chat

export function explainTask({ exercise, chosenIndex }: { exercise: Exercise; chosenIndex: number }) {
  return {
    prompt: `Explain step by step why the correct answer works and the learner's choice does not. For code output, trace execution line by line, including call stacks, queues and variable values when relevant.

## Question
${exercise.prompt}
${exercise.code ? `\`\`\`${exercise.codeLanguage || ''}\n${exercise.code}\n\`\`\`` : ''}

Options:
${exercise.options.map((o, i) => `${i + 1}. ${o}`).join('\n')}

Correct choice: ${exercise.correctIndex + 1}. Learner choice: ${chosenIndex + 1}.`,
  }
}

const MEM_KINDS = ['function', 'string', 'number', 'boolean', 'object', 'undefined', 'uninitialized', 'other']

const memoryChangeSchema = obj({ name: str, value: str, kind: enumString(...MEM_KINDS) })
const traceSchema = obj({
  mistake: str,
  takeaway: str,
  steps: arr(obj({
    line: int, phase: str, title: str, say: str, note: str, skipped: bool,
    memoryChanges: arr(memoryChangeSchema), outOfScope: arr(str), printed: arr(str),
  })),
})

type TraceSource = Pick<Exercise, 'type' | 'title' | 'prompt' | 'code' | 'codeLanguage' | 'options' | 'correctIndex'>
type MemoryValue = NonNullable<TraceStep['memory']>[number]
type TraceDelta = Omit<TraceStep, 'memory' | 'output'> & {
  memoryChanges: Omit<MemoryValue, 'changed'>[]
  outOfScope: string[]
  printed: string[]
}

function decodeTrace(data: unknown): CodeTrace {
  const trace = data as Omit<CodeTrace, 'steps'> & { steps: TraceDelta[] }
  if (!Array.isArray(trace?.steps) || !trace.steps.some((step) => Array.isArray(step?.memoryChanges))) return data as CodeTrace

  const memory = new Map<string, MemoryValue>()
  const output: string[] = []
  return {
    ...trace,
    steps: trace.steps.map(({ memoryChanges, outOfScope, printed, ...step }) => {
      for (const name of outOfScope || []) memory.delete(name)
      const changed = new Set<string>()
      for (const entry of memoryChanges || []) {
        const previous = memory.get(entry.name)
        if (previous?.value !== entry.value || previous.kind !== entry.kind) changed.add(entry.name)
        memory.set(entry.name, entry)
      }
      output.push(...(printed || []))
      return {
        ...step,
        memory: [...memory.values()].map((entry) => ({ ...entry, changed: changed.has(entry.name) })),
        output: [...output],
      }
    }),
  }
}

export function traceTask({ exercise, chosenIndex }: { exercise: TraceSource; chosenIndex?: number | null }) {
  const numbered = (exercise.code || '').split('\n').map((line, i) => `${i + 1}| ${line}`).join('\n')
  const correct = exercise.options?.[exercise.correctIndex]
  const wrong = Number.isInteger(chosenIndex) && chosenIndex !== exercise.correctIndex ? exercise.options?.[chosenIndex] : undefined
  return {
    schema: traceSchema,
    decode: decodeTrace,
    prompt: `Prepare an interactive trace of the code.

Use 3–8 steps in execution order, up to 10 if necessary. Highlight a real 1-based line each time. Group routine operations and split significant operations on the same line. Keep "title" and "say" short. Explain meaningful state changes${wrong !== undefined ? ' and where the learner’s assumption fails' : ''}.
Use "phase" for useful stages, "note" for a short inline comment, and "skipped" if the highlighted line does nothing.
- "memoryChanges": only new or changed values after that step. Keep up to six relevant names in scope. Show exact values (quote strings); use kind "uninitialized" for TDZ and "other" for queues.
- "outOfScope": names to remove when leaving their scope. "printed": only new console lines, exactly as printed. Use [] when nothing changes.
- "mistake": the key behavior or misconception in one sentence. "takeaway": one concise rule.

${exercise.title ? `${clip(exercise.title, 120)}\n` : ''}${clip(exercise.prompt, 500)}
${correct === undefined ? '' : `Expected answer: ${clip(correct, 300)}\n`}${wrong === undefined ? '' : `Learner chose: ${clip(wrong, 300)}\n`}Code (${clip(exercise.codeLanguage, 40)}):
\`\`\`
${numbered}
\`\`\``,
  }
}

export function chatTask({ context, history, question }: {
  context?: string
  history?: { role: 'user' | 'assistant'; content: string }[]
  question: string
}) {
  const conv = (history || []).map((m) => `**${m.role === 'user' ? 'Learner' : 'Thinkling'}:** ${m.content}`).join('\n\n')
  return {
    prompt: `Answer the learner's follow-up in the context of the exercise. Diagnose code using the current learner workspace files and the supplied test results. The learner may have edited the code since the last test run: distinguish current source from earlier errors. When files or test results are unavailable, say what is missing instead of assuming the code is empty or inventing failures. Explain unfamiliar notation and placeholder identifiers when relevant to the learner's question.

## Exercise context
${context}

${conv ? `## Conversation so far\n${conv}\n` : ''}
## Learner question
${question}`,
  }
}

export function pingTask() {
  return { schema: obj({ ok: bool, message: str }), prompt: 'Connection test. Return ok=true and a short greeting in "message".' }
}
