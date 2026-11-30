import { arr, num, str } from '../schema.ts'
import type { BlockSpec } from '../schema.ts'

const scores = arr(num)

export const spec: BlockSpec = {
  id: 'confusion-matrix',
  version: '1.1.0',
  engine: '^1.1.0',
  summary: 'A classifier\'s scores on a line; the learner moves the decision threshold and watches the confusion matrix, precision, recall, F1 and accuracy change.',
  schema: {
    instruction: str,
    positiveLabel: str,
    negativeLabel: str,
    positives: scores,
    negatives: scores,
    threshold: num,
  },
  instructions: 'classification metrics: the confusion matrix, precision, recall, F1, accuracy, or the trade-off of a decision threshold. "positives" are the scores (0–1) the model gave to examples that really are "positiveLabel" (e.g. "spam"); "negatives" are the scores of real "negativeLabel" examples (e.g. "regular"). Give 8–60 of each, overlapping in the middle so no threshold is perfect, with most positives high and most negatives low. "threshold" (usually 0.5) is where the slider starts; scores at or above it count as positive. "instruction" says what to move and watch.',
  exercise: {
    schema: {
      positiveLabel: str,
      negativeLabel: str,
      positives: scores,
      negatives: scores,
      threshold: num,
      minRecall: num,
      minPrecision: num,
    },
    instructions: 'the learner sets a decision threshold that meets a business requirement. Use scores as in the visualization. "minRecall" and "minPrecision" (0–1, 0 when that metric does not matter) are the requirement, e.g. catch at least 90% of spam with precision at least 85%. The app rejects requirements no threshold meets, starts the slider at "threshold" or a nearby failing value and grades the learner\'s threshold. State the requirement in "prompt".',
  },
}
