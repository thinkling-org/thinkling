import { arr, bool, int, obj, str } from '../src/blocks/schema.ts'
import type { BlockSpec } from '../src/blocks/schema.ts'
import {
  blockCatalog, exerciseBlocks, interactionInstructions, interactionSchema, selectBlocks, visualizationInstructions, visualizationSchema,
} from '../src/blocks/catalog.ts'
import type { Exercise, ExerciseStage, Lesson, LessonActivity, LessonKind, Plan, PlanDomain, Profile, Runtime } from '../src/domain.ts'
import { CODING_CHECK_PRACTICE_COUNT, guidedLessonRequirements } from '../src/lib/lesson-flow.ts'
import { PLAN_DOMAINS, planDomain, sandboxEnvironment } from '../src/lib/plan-domains.ts'
import { usesProjectPreview } from '../src/lib/project-exercise.ts'
import { PROJECT_TOOLCHAINS, type PreparedProject, type ProjectRecipe } from '../src/lib/project-recipe.ts'
import { ACTIVITY_TYPES, DATASET_FILE, includePlannedActivity, plannedActivity } from './lesson-activities.ts'
import { availableBlockSpecs } from './plugins.ts'
import { browserChecksSchema, clip, enumString, fileArr, fmtFiles } from './prompt-format.ts'
import { envFor } from './sandbox.ts'

const LANGUAGES = [
  'javascript', 'typescript', 'python', 'go', 'rust', 'java', 'csharp', 'cpp',
  'php', 'ruby', 'kotlin', 'swift', 'sql', 'other',
]
const LESSON_KINDS = ['theory', 'output', 'code', 'mixed', 'design', 'test']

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
- For a language curriculum, start with the first useful program or expression the learner can read, explain where the language is used, and teach the syntax and concepts needed to predict or change its result. Advance from the learner's existing knowledge and introduce tools or libraries when a goal requires them.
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

// ---------------------------------------------------------------- lesson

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
    ...(usesProjectPreview(runtime)
      ? { files: fileArr, solutionFiles: fileArr, browserChecks: browserChecksSchema }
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

export function codeRules(lang: string, runtime?: Runtime, environment = lang, project?: ProjectRecipe) {
  if (usesProjectPreview(runtime)) return `
- This is a runnable project. Use actual framework source files and visible changes in its output.
- "files": complete contents of just the starter files that differ from the supplied project. "fileName": exact learner-editable path from "files". "solutionFiles": complete contents of the changed solution files. Keep the starter manifest, lockfile, build script and installed dependencies intact. Source must build offline and any assets must be local.
- "browserChecks": 2–4 deterministic browser checks. Each { name, steps } starts on a fresh page with cleared storage. Use click, fill, submit, expectText, expectValue, expectCount and expectVisible. There is no reload step. Prefer semantic selectors or stable selectors already in the project. Supply any test hooks in the starter. Assert the behavior in the learning goal and use expectVisible when visibility matters. Use an empty value for click, submit and expectVisible. Every check needs an assertion. Compile both versions; the starter fails at least one assertion and the reference passes all checks.`
  if (project && runtime === 'docker') return `
- Use the supplied project starter and its installed dependencies in /workspace. Base the exercise on framework behavior, such as resolving a route, rendering a view, validating input, or returning a response.
- "files": complete contents of only the changed starter files. "fileName": exact learner-editable path from "files". "solutionFiles": complete contents of only the changed solution files. Keep the dependency manifest and lockfile intact. Use local or in-memory test data and supply any configuration the exercise needs.
- "testFiles": a small native test harness under tests/ that exercises the real framework. "testCommand": one local command, for example \`${envFor(environment)?.testExample || 'bash tests/run.sh'}\`. Print PASS <name> or FAIL <name> :: <reason> for each check; exit 0 only when all pass. Starter files must run and fail at least one check; the reference must pass all checks.`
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

function lessonBlocks(lesson: Lesson, domain: PlanDomain, runtime?: Runtime) {
  const fallback = domain === 'machine-learning' && lesson.kind !== 'test'
    ? ['linear-regression', 'gradient-descent']
    : LEGACY_LESSON_BLOCKS[lesson.kind]
  const selected = Array.isArray(lesson.blocks) ? lesson.blocks : fallback || []
  if (!selected.length) return []

  const blocks: BlockSpec[] = []
  for (const block of selectBlocks(selected, availableBlockSpecs())) {
    const candidateBlocks = [...blocks, block]
    const activity = plannedActivity(lesson, runtime, candidateBlocks)
    const schema = lessonSchema(candidateBlocks, lesson.kind, runtime, activity)
    const escapedSchemaSize = JSON.stringify(JSON.stringify(schema)).length
    if (escapedSchemaSize <= LESSON_SCHEMA_ARG_LIMIT) blocks.push(block)
    if (blocks.length === 2) break
  }
  return blocks
}

function lessonSequenceInstructions(kind: LessonKind, hasProject: boolean, productive: string) {
  if (kind === 'test') {
    if (hasProject) {
      return 'Use 2–4 checks on skills already taught in this module. Include a runnable coding task that brings those skills together in one feature. Use any other checks for distinct decisions or misconceptions.'
    }
    return 'Use 4–6 check exercises on completed topics in this module. Mix the available exercise types to match the skill. Use code only for coding skills.'
  }

  const { format, minCards, maxCards, minPracticeCards } = guidedLessonRequirements(kind, hasProject)
  if (format === 'project') {
    return `Use ${minCards}–${maxCards} cards in order:
1. A worked example showing how the framework mechanism produces an observable result.
2. At least ${minPracticeCards} guided coding tasks in the running project. First complete a small part, then adapt it to a new case.
3. An independent runnable coding check that applies the same mechanism to a different case.
Use the shortest sequence that teaches the skill. Add a prediction or explanation only when it addresses a different misconception.`
  }

  const practiceRequirements = kind === 'design'
    ? 'Use decisions, predictions, estimates and explanations.'
    : `A coding check needs ${CODING_CHECK_PRACTICE_COUNT} preceding coding practice cards, first a tiny completion, then a small modification.`
  return `Use ${minCards}–${maxCards} cards in order:
1. One or two learn cards with a worked example and the syntax needed to reproduce it.
2. At least ${minPracticeCards} practice cards, usually four. Predict, complete one gap, modify and explain. Include at least one productive task (${productive}).
3. One or two checks on the same mechanism with less scaffolding: ${CHECK_BY_KIND[kind] || CHECK_BY_KIND.mixed}. Use familiar syntax.
4. Optional final choice challenge on a demonstrated mechanism.
${practiceRequirements}`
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
  const module = plan.modules[moduleIndex]
  const lesson = module.lessons[lessonIndex]
  const language = plan.language || 'javascript'
  const domain = planDomain(plan)
  const assessment = lesson.kind === 'test'
  const projectLesson = !!project || usesProjectPreview(runtime)
  const guidedProject = guidedLessonRequirements(lesson.kind, projectLesson).format === 'project'
  const design = lesson.kind === 'design'
  const blocks = lessonBlocks(lesson, domain, runtime)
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
  const completed = (assessment ? [module] : plan.modules.slice(0, moduleIndex + 1))
    .flatMap((item) => item.lessons.slice(0, item === module ? lessonIndex : undefined).filter(({ status }) => status === 'done'))
  const earlier = completed.slice(assessment ? -8 : -4).map((l) => clip(l.focus || l.title, 120)).filter(Boolean)
  const upcoming = guidedProject ? module.lessons.slice(lessonIndex + 1, lessonIndex + 3).map((l) => clip(l.focus || l.title, 120)).filter(Boolean) : []
  const gaps = (weakSpots || []).slice(0, 4).map((spot) => clip(spot, 100)).filter(Boolean)
  const sequence = lessonSequenceInstructions(lesson.kind, projectLesson, productive)
  const projectTeaching = projectLesson
    ? `\n## Teaching in the project
- Center the explanation, practice, quiz and independent check on the framework behavior in the lesson focus. A static content edit can orient the learner in the first example. Then show what the framework contributes to the result, such as a script value rendered by a Vue template or a route mapped to a server response.
- A "learn" card is a read-only worked example. Introduce what to look at in the displayed snippet, explain how it works, and state what it would produce. Give the learner enough context to read the example on this screen. Do not ask them to open, edit or save files, enter commands, or operate the preview on a knowledge card.
- Each "code" card opens a separate workspace in the editor with the earlier features the task needs. Put instructions for editing and running the project on these cards only. Build each starter so the learner can begin at the stated task without copying the previous example.
- Keep test IDs, selectors, fixture names and test harness details out of learner-facing prompts, requirements, quiz answers and flashcards unless they are an explicit learning goal. Describe the effect the learner should see.
- Leave build status and test verification status to the app. ${usesProjectPreview(runtime) ? 'On code cards, use the Build preview action when the learner needs to see an edit. Saving alone does not rebuild the preview.' : 'On code cards, use the actual run or test command when directing the learner to verify a result.'}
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
- Set "codeLanguage" to the syntax of the displayed code, including code inside visualizations. Use labels such as "tsx", "vue", "blade", "pgsql", "powershell", "dockerfile" or "dart" for those formats.
${assessment ? '' : `- "learn": name one concept. Explain the problem, mechanism and what to watch in up to 70 words. Give up to ${guidedProject ? 14 : 8} lines of example code where useful, a brief explanation and 2–3 key points.\n`}- "choice": 3–4 options, zero-based "correctIndex" and a brief explanation. For output questions use exact output and plausible mistakes.
- "open": one question, a concise reference answer and a key point per criterion.
${design ? '' : `- "code": ${guidedProject ? '1–3 requirements tied to the learning goal' : '3–5 requirements'}. State exact output only if required. Give one analogous syntax reminder per concept, a concise scaffold and a complete reference solution. The starter must fail a test and the reference must pass all tests. Use consistent identifiers.
${codeRules(language, runtime, project?.environment ?? sandboxEnvironment(plan), project ? plan.project : undefined)}\n`}${visualization}${interaction}
- Give 2–4 concise flashcards for the key concepts.

## Context
Learner: ${clip(profile.description, 2000)}
Level: ${clip(plan.level, 60)} — ${clip(plan.levelSummary, 220)}
Daily time: ${profile.minutesPerDay} min. Style: ${STYLE_LABEL[profile.style] || STYLE_LABEL.balanced}
Goal: ${clip(plan.goal, 240)}
${gaps.length ? `Gaps: ${gaps.join('; ')}\n` : ''}Module: ${clip(module.title, 100)} — ${clip(module.description, 220)}
Lesson: ${clip(lesson.title, 100)} (${lesson.kind}, ${language}). Focus: ${clip(lesson.focus, 240)}
${earlier.length ? `Completed topics: ${earlier.join('; ')}\n` : ''}${upcoming.length ? `Upcoming topics to leave for later lessons: ${upcoming.join('; ')}\n` : ''}${starterContext}`.trimEnd(),
  }
}
