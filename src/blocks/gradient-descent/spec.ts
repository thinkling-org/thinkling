import { int, num, str } from '../schema.ts'
import type { BlockSpec } from '../schema.ts'

const goal = { type: 'string', enum: ['converge', 'oscillate', 'diverge'] }

export const spec: BlockSpec = {
  id: 'gradient-descent',
  version: '1.1.0',
  engine: '^1.1.0',
  summary: 'A ball descends a quadratic loss curve step by step; the learner sets the learning rate, predicts each step and sees slow convergence, oscillation or divergence.',
  schema: {
    instruction: str,
    parameterLabel: str,
    curvature: num,
    minimum: num,
    floor: num,
    start: num,
    learningRate: num,
  },
  instructions: 'gradient descent, the learning rate, convergence, oscillation or divergence. The loss is L(w) = curvature·(w − minimum)² + floor over one parameter named "parameterLabel" (e.g. "w"). Use simple numbers, e.g. curvature 1, minimum 3, floor 1, start 0. "learningRate" is where the slider starts; 1/(2·curvature) reaches the minimum in one step, above 1/curvature the steps diverge. The learner clicks Step, can predict each step first, and watches the update w ← w − η·∂L/∂w. "instruction" says what to try, e.g. compare a small and a large learning rate.',
  exercise: {
    schema: {
      parameterLabel: str,
      curvature: num,
      minimum: num,
      floor: num,
      start: num,
      goal,
      maxSteps: int,
    },
    instructions: 'the learner picks a learning rate for a quadratic loss as in the visualization (same "parameterLabel", "curvature", "minimum", "floor" and "start" rules). "goal": "converge" (reach the minimum within "maxSteps", 2–30 steps), "oscillate" (overshoot to the other side on every step but still converge) or "diverge" (each step lands further away). The app starts the slider at a tiny rate, lets the learner try steps and grades the chosen rate. State the goal in "prompt".',
  },
}
