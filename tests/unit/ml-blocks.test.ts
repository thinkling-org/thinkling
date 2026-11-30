import { describe, expect, it } from 'vitest'
import { blockDefinition, gradeInteraction, readInteraction, readLessonVisualization } from '../../src/blocks/registry.ts'
import { bestBoundary, buildClassifierModel, evaluateBoundary } from '../../src/blocks/decision-boundary/classifier.ts'
import { atMinimum, finished, initialPosition, judge, regime, step, stepKind, stepsToMinimum } from '../../src/blocks/gradient-descent/descent.ts'
import { evaluateThreshold, solution } from '../../src/blocks/confusion-matrix/threshold.ts'

// Two clusters a straight line separates: class 0 bottom left, class 1 top right.
const separable = [
  [1, 1, 0], [2, 1.5, 0], [1.5, 2.5, 0], [3, 2, 0], [2.5, 3, 0],
  [7, 7, 1], [8, 6, 1], [6.5, 8, 1], [8.5, 8.5, 1], [7.5, 9, 1],
].map(([x, y, label]) => ({ x, y, label }))
// The same clusters with one class-0 point inside the class-1 cluster: at most 10/11 reachable.
const noisy = [...separable, { x: 7.8, y: 7.6, label: 0 }]

const exercise = (interaction: Record<string, unknown>) => ({ id: 'e', type: 'interactive', stage: 'check', prompt: 'Do it.', interaction }) as any

describe('decision-boundary block', () => {
  it('finds the best reachable boundary', () => {
    const model = buildClassifierModel(separable)!
    expect(model.best.accuracy).toBe(1)
    expect(evaluateBoundary(model.points, model.best).wrong).toEqual([])
    expect(bestBoundary(buildClassifierModel(noisy)!.points).accuracy).toBeCloseTo(10 / 11)
  })

  it('rejects one class only, too few points and targets no line reaches', () => {
    expect(buildClassifierModel(separable.map((p) => ({ ...p, label: 0 })))).toBeNull()
    expect(buildClassifierModel(separable.slice(0, 4))).toBeNull()
    const task = { type: 'decision-boundary', xLabel: 'links', yLabel: 'caps', negativeLabel: 'regular', positiveLabel: 'spam', points: noisy }
    expect(readInteraction(exercise({ ...task, targetAccuracy: 1 }))).toBeNull()
    expect(readInteraction(exercise({ ...task, targetAccuracy: 0.9 }))).not.toBeNull()
  })

  it('starts the sliders where the goal is not met yet and grades the learner boundary', () => {
    const task = exercise({ type: 'decision-boundary', xLabel: 'links', yLabel: 'caps', negativeLabel: 'regular', positiveLabel: 'spam', points: separable, targetAccuracy: 1 })
    const data = readInteraction(task)
    expect(evaluateBoundary(data.model.points, data.initial).accuracy).toBeLessThan(1)
    expect(gradeInteraction(task, data.model.best).verdict).toBe('correct')
    expect(gradeInteraction(task, { angle: 225, offset: -5 }).verdict).toBe('wrong')
    expect(gradeInteraction(task, null)).toMatchObject({ verdict: 'wrong', score: 0 })
  })

  it('needs an instruction as a visualization', () => {
    const visualization = { type: 'decision-boundary', xLabel: 'a', yLabel: 'b', negativeLabel: 'n', positiveLabel: 'p', points: separable }
    expect(readLessonVisualization({ type: 'learn', visualization: { ...visualization, instruction: '' } })).toBeNull()
    expect(readLessonVisualization({ type: 'learn', visualization: { ...visualization, instruction: 'Turn it.' } })?.initial).toEqual({ angle: 90, offset: 5 })
  })
})

describe('gradient-descent block', () => {
  const model = { curvature: 1, minimum: 3, floor: 1, start: 0 }

  it('classifies learning rates by what the steps do', () => {
    expect([10, 50, 75, 100, 110].map(regime)).toEqual(['slow', 'exact', 'oscillate', 'bounce', 'diverge'])
    expect(stepsToMinimum(50)).toBe(1)
    expect(stepsToMinimum(100)).toBe(Infinity)
    expect(stepsToMinimum(25)).toBe(7) // the distance halves each step: 0.5^7 < 1%
  })

  it('takes steps against the slope and names what each step did', () => {
    expect(step(model, 0, 25)).toBeCloseTo(1.5)
    expect(stepKind(model, 0, step(model, 0, 25))).toBe('closer')
    expect(stepKind(model, 0, step(model, 0, 75))).toBe('over')
    expect(stepKind(model, 0, step(model, 0, 120))).toBe('away')
  })

  it('lets the learner observe rates that need more than 15 steps to converge', () => {
    const history = [model.start]
    while (!finished(model, history, 30)) history.push(step(model, history.at(-1)!, 10))
    expect(history.length - 1).toBe(stepsToMinimum(10))
    expect(atMinimum(model, history.at(-1)!)).toBe(true)
    expect(judge('converge', 10, 30)).toBe('correct')
  })

  it('grades the chosen rate against the goal', () => {
    expect(judge('converge', 50, 3)).toBe('correct')
    expect(judge('converge', 25, 4)).toBe('almost')
    expect(judge('converge', 2, 10)).toBe('wrong')
    expect(judge('oscillate', 75, 5)).toBe('correct')
    expect(judge('diverge', 100, 5)).toBe('almost')
    expect(judge('converge', initialPosition('converge', 30), 30)).not.toBe('correct')
  })

  it('normalizes an exercise and explains the grade', () => {
    const task = exercise({ type: 'gradient-descent', parameterLabel: 'w', ...model, goal: 'converge', maxSteps: 5 })
    expect(readInteraction(task)).toMatchObject({ goal: 'converge', maxSteps: 5, initialPosition: 2 })
    expect(gradeInteraction(task, { position: 40 })).toMatchObject({ verdict: 'correct' })
    expect(gradeInteraction(task, { position: 120 }).feedback).toContain('never settle')
    expect(readInteraction(exercise({ type: 'gradient-descent', parameterLabel: 'w', ...model, goal: 'fast', maxSteps: 5 }))).toBeNull()
    expect(readInteraction(exercise({ type: 'gradient-descent', parameterLabel: 'w', ...model, start: 3, goal: 'converge', maxSteps: 5 }))).toBeNull()
  })
})

describe('confusion-matrix block', () => {
  const scores = { positives: [0.95, 0.9, 0.8, 0.7, 0.6, 0.4], negatives: [0.1, 0.2, 0.3, 0.45, 0.65, 0.05] }

  it('counts the confusion matrix and metrics at a threshold', () => {
    expect(evaluateThreshold(scores, 0.5)).toMatchObject({ tp: 5, fn: 1, fp: 1, tn: 5, precision: 5 / 6, recall: 5 / 6 })
    expect(evaluateThreshold(scores, 0.4).recall).toBe(1)
  })

  it('rejects requirements no threshold meets and grades the learner threshold', () => {
    const base = { type: 'confusion-matrix', positiveLabel: 'spam', negativeLabel: 'regular', ...scores, threshold: 0.5 }
    expect(readInteraction(exercise({ ...base, minRecall: 1, minPrecision: 1 }))).toBeNull()
    const task = exercise({ ...base, minRecall: 1, minPrecision: 0.75 })
    expect(solution(scores, { minRecall: 1, minPrecision: 0.75 })).not.toBeNull()
    expect(gradeInteraction(task, { threshold: 0.4 }).verdict).toBe('correct')
    expect(gradeInteraction(task, { threshold: 0.9 }).verdict).toBe('wrong')
    expect(gradeInteraction(task, { threshold: 0.4 }).feedback).toContain('recall')
  })

  it('moves the starting threshold off a value that already meets the goal', () => {
    const data = readInteraction(exercise({ type: 'confusion-matrix', positiveLabel: 'spam', negativeLabel: 'regular', ...scores, threshold: 0.4, minRecall: 1, minPrecision: 0.75 }))
    expect(evaluateThreshold(scores, data.threshold).recall < 1 || evaluateThreshold(scores, data.threshold).precision < 0.75).toBe(true)
  })

  it('describes the scores for the tutor', () => {
    const visualization = readLessonVisualization({ type: 'learn', visualization: { type: 'confusion-matrix', instruction: 'Move it.', positiveLabel: 'spam', negativeLabel: 'regular', ...scores, threshold: 0.5 } })
    expect(blockDefinition('confusion-matrix').describe(visualization)).toContain('Scores of real "spam": [0.95')
  })
})
