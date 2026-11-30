import { regime } from './descent.ts'

type Translate = (message: string, values?: readonly unknown[]) => string

/** What happens at this slider position: grader feedback and the component's tip. */
export function regimeText(t: Translate, position: number) {
  switch (regime(position)) {
    case 'slow': return t('Each step is a fraction of the slope. Near the minimum the slope flattens, so the steps shrink and never overshoot.')
    case 'exact': return t('This learning rate reaches the minimum of this parabola in one step. For a real network no such value can be computed in advance.')
    case 'oscillate': return t('The step is too large, so the parameter jumps to the other side, but closer each time. It converges in a zigzag.')
    case 'bounce': return t('Every step lands at the same distance on the other side. The loss stays the same and training makes no progress.')
    default: return t('Each jump lands further away than the last and the loss grows instead of falling. Training like this ends in NaN values.')
  }
}
