export type BrowserCheckStep =
  | { action: 'click' | 'submit' | 'expectVisible'; selector: string; value: '' }
  | { action: 'fill' | 'expectText' | 'expectValue'; selector: string; value: string }
  | { action: 'expectCount'; selector: string; value: string }

export const BROWSER_CHECK_ACTIONS = ['click', 'fill', 'submit', 'expectText', 'expectValue', 'expectCount', 'expectVisible'] as const
export interface BrowserCheck { name: string; steps: BrowserCheckStep[] }
const checkActions = new Set<string>(BROWSER_CHECK_ACTIONS)

export function validBrowserChecks(value: unknown): value is BrowserCheck[] {
  if (!Array.isArray(value) || !value.length || value.length > 6) return false
  return value.every((check) => {
    if (typeof check?.name !== 'string' || !check.name.trim() || check.name.length > 120
      || !Array.isArray(check.steps) || !check.steps.length || check.steps.length > 12) return false
    return check.steps.every((step) => typeof step?.selector === 'string' && !!step.selector.trim()
      && step.selector.length <= 160 && checkActions.has(step.action)
      && typeof step.value === 'string' && step.value.length <= 512
      && (step.action !== 'expectCount' || /^(0|[1-9]\d{0,3})$/.test(step.value)))
      && check.steps.some(({ action }) => action.startsWith('expect'))
  })
}
