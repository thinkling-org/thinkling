// System instructions and prompts for assessment, repair and tutor feedback.
import { arr, bool, int, obj, str } from '../src/blocks/schema.ts'
import type { CodeTrace, Exercise, Runtime, TestRun, TraceStep, WorkspaceFile } from '../src/domain.ts'
import { languageName } from '../src/lib/languages.ts'
import { usesProjectPreview } from '../src/lib/project-exercise.ts'
import { codeRules } from './learning-prompts.ts'
import { browserChecksSchema, clip, enumString, fileArr, fmtFiles } from './prompt-format.ts'
import { envFor } from './sandbox.ts'

export { understandTask, planTask, refinePlanTask, lessonTask } from './learning-prompts.ts'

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

export function fixTestsTask({ exercise, language, solutionRun, starterRun, runtime }: {
  exercise: Exercise
  language?: string
  solutionRun?: TestRun
  starterRun?: TestRun
  runtime?: Runtime
}) {
  const lang = language || exercise.codeLanguage || 'javascript'
  if (usesProjectPreview(runtime)) {
    return {
      schema: obj({ files: fileArr, solutionFiles: fileArr, browserChecks: browserChecksSchema, note: str }),
      prompt: `Repair this project exercise using the actual Chromium test output. Preserve requirements and make the starter compile while failing a check. Make the reference solution pass all checks.

${exercise.prompt}
${(exercise.requirements || []).join('\n')}

Starter source files:
${fmtFiles(exercise.files?.filter(({ path }) => path === exercise.fileName))}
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
