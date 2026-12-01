// Subject areas of a plan. Shared by the server (prompts) and the renderer (sandbox choice).
import type { PlanDomain } from '../domain.ts'
import { VUE_ENVIRONMENT } from './vue-project.ts'

export const PLAN_DOMAINS: readonly PlanDomain[] = ['programming', 'machine-learning']
export const ML_SANDBOX_ENVIRONMENT = 'python-ml'

/** The plan's domain; plans made before domains existed are programming plans. */
export function planDomain(plan?: { domain?: unknown } | null): PlanDomain {
  return plan?.domain === 'machine-learning' ? 'machine-learning' : 'programming'
}

/**
 * Docker image key for the plan's code exercises (a key of the server's ENVS).
 * Machine learning plans get Python with numpy, pandas, scikit-learn and matplotlib.
 */
export function sandboxEnvironment(plan?: { domain?: unknown; language?: unknown; framework?: unknown; title?: string; goal?: string } | null): string {
  if (planDomain(plan) === 'machine-learning') return ML_SANDBOX_ENVIRONMENT
  if (plan?.framework === 'vue'
    || (plan?.framework == null && /\bvue(?:\.js)?\b/i.test(`${plan?.title ?? ''} ${plan?.goal ?? ''}`))) return VUE_ENVIRONMENT
  return String(plan?.language || '').toLowerCase()
}
