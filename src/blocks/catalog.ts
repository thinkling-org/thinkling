// Specs of the built-in blocks, in the order the model sees them.
// Server-safe: no Vue or browser code may be imported from here.
import { spec as codeComparison } from './code-comparison/spec.ts'
import { spec as linearRegression } from './linear-regression/spec.ts'
import { spec as codeDefinitions } from './code-definitions/spec.ts'
import { spec as stepTrace } from './step-trace/spec.ts'
import { spec as stateInspector } from './state-inspector/spec.ts'
import { spec as valueChart } from './value-chart/spec.ts'
import { spec as logicCircuit } from './logic-circuit/spec.ts'
import { spec as stepOrdering } from './step-ordering/spec.ts'
import { spec as diagnosis } from './diagnosis/spec.ts'
import { spec as systemSim } from './system-sim/spec.ts'
import { spec as decisionBoundary } from './decision-boundary/spec.ts'
import { spec as gradientDescent } from './gradient-descent/spec.ts'
import { spec as confusionMatrix } from './confusion-matrix/spec.ts'
import { blockSchema } from './schema.ts'
import type { BlockSpec } from './schema.ts'

export const BLOCK_SPECS: readonly BlockSpec[] = [
  codeComparison, linearRegression, codeDefinitions, stepTrace, stateInspector,
  valueChart, logicCircuit, stepOrdering, diagnosis, systemSim,
  decisionBoundary, gradientDescent, confusionMatrix,
]

export const BLOCK_IDS = BLOCK_SPECS.map((spec) => spec.id)

/** Stored data written before blocks were versioned counts as the first version. */
export const UNVERSIONED = '1.0.0'

/**
 * Record which block version produced the data, so a later version can migrate it.
 * `installed` adds plugin versions (the renderer's list of installed plugins).
 */
export function stampBlockVersion<T extends { type?: unknown }>(
  data: T,
  installed: readonly { id: string; version: string }[] = [],
): T & { blockVersion?: string } {
  const spec = [...BLOCK_SPECS, ...installed].find((candidate) => candidate.id === data?.type)
  return spec ? { ...data, blockVersion: spec.version } : data
}

/** Select installed blocks in the order requested by the lesson. */
export function selectBlocks(ids: readonly string[], available: readonly BlockSpec[] = BLOCK_SPECS): readonly BlockSpec[] {
  const byId = new Map(available.map((spec) => [spec.id, spec]))
  return [...new Set(ids)].flatMap((id) => {
    const spec = byId.get(id)
    return spec ? [spec] : []
  })
}

/** One line per block for the planner: id and summary only, never the full spec. */
export function blockCatalog(specs: readonly BlockSpec[] = BLOCK_SPECS) {
  return specs.map(({ id, summary }) => `  - "${id}": ${summary}`).join('\n')
}

/** Schema of a learn card's `visualization`: null or one of the given blocks. */
export function visualizationSchema(specs: readonly BlockSpec[] = BLOCK_SPECS) {
  return specs.length ? { anyOf: [{ type: 'null' }, ...specs.map(blockSchema)] } : { type: 'null' }
}

/** Model instructions for the given blocks, as a nested Markdown list. */
export function visualizationInstructions(specs: readonly BlockSpec[] = BLOCK_SPECS) {
  return specs.map(({ id, instructions }) => `  - "${id}": ${instructions.replaceAll('\n', '\n    ')}`).join('\n')
}

/** The blocks among `specs` that can be interactive exercises. */
export const exerciseBlocks = (specs: readonly BlockSpec[]) => specs.filter((spec) => spec.exercise)

/** Task data of one exercise-capable block. Only interactive cards have this field. */
export function interactionSchema(specs: readonly BlockSpec[]) {
  const blocks = exerciseBlocks(specs)
  return { anyOf: blocks.map((spec) => blockSchema({ ...spec, schema: spec.exercise.schema })) }
}

/** Model instructions for the exercise mode of the given blocks, as a nested Markdown list. */
export function interactionInstructions(specs: readonly BlockSpec[]) {
  return exerciseBlocks(specs)
    .map(({ id, exercise }) => `  - "${id}": ${exercise.instructions.replaceAll('\n', '\n    ')}`)
    .join('\n')
}
