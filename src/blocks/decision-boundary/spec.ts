import { arr, int, num, obj, str } from '../schema.ts'
import type { BlockSpec } from '../schema.ts'

const points = arr(obj({ x: num, y: num, label: int }))

export const spec: BlockSpec = {
  id: 'decision-boundary',
  version: '1.1.0',
  engine: '^1.1.0',
  summary: 'Two classes on a plane; the learner rotates and shifts a linear decision boundary and watches accuracy and misclassified points.',
  schema: {
    instruction: str,
    xLabel: str,
    yLabel: str,
    negativeLabel: str,
    positiveLabel: str,
    points,
  },
  instructions: 'binary classification, a linear decision boundary, weights and bias, or why some data is not linearly separable. Give 12–40 "points" with two numeric features and "label" 0 ("negativeLabel", e.g. "regular email") or 1 ("positiveLabel", e.g. "spam"), at least 4 of each, in clusters a straight line can separate (or nearly, when the lesson is about errors). Name the features with units in "xLabel" and "yLabel". The learner sets the angle and the offset with sliders; the app shows the accuracy and marks the misclassified points. "instruction" says what to adjust and watch.',
  exercise: {
    schema: {
      xLabel: str,
      yLabel: str,
      negativeLabel: str,
      positiveLabel: str,
      points,
      targetAccuracy: num,
    },
    instructions: 'the learner places a linear boundary that separates two classes. Give 12–40 "points" with "label" 0 or 1 (at least 4 of each) and the labels and features as for the visualization. "targetAccuracy" (0.6–1) is the share of points that must end on the correct side; use 1 only when a straight line can separate the classes completely. The app rejects a target no line reaches and grades the learner\'s accuracy. State the goal in "prompt".',
  },
}
