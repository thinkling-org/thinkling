/// <reference lib="dom" />
import type { WebContents } from 'electron'
import type { BrowserCheck, BrowserCheckStep } from '../src/lib/project-checks.ts'
import type { TestRun } from '../src/domain.ts'

async function browserStep(step: BrowserCheckStep): Promise<string | null> {
  const element = document.querySelector(step.selector)
  const visible = (el: Element | null) => el?.checkVisibility({ opacityProperty: true, visibilityProperty: true })
  const actual = (value: string) => value === step.value ? null : `${step.selector}: ${JSON.stringify(value)} ≠ ${JSON.stringify(step.value)}`
  if (step.action === 'expectCount') return actual(String(document.querySelectorAll(step.selector).length))
  if (!element) return `Element not found: ${step.selector}`
  if (step.action === 'expectVisible') return visible(element) ? null : `Element is hidden: ${step.selector}`
  if (step.action === 'expectText') return actual(element.textContent.trim().replace(/\s+/g, ' '))
  if (step.action === 'expectValue') return actual('value' in element ? String(element.value) : '')
  if (step.action === 'submit') {
    if (!(element instanceof HTMLFormElement)) return `Expected a form: ${step.selector}`
    element.requestSubmit()
    return null
  }
  if (!(element instanceof HTMLElement) || !visible(element) || element.matches(':disabled')) {
    return `Element is not interactive: ${step.selector}`
  }
  if (step.action === 'click') {
    element.click()
    return null
  }
  if (!(element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement || element instanceof HTMLSelectElement)) {
    return `Expected an input: ${step.selector}`
  }
  element.value = step.value
  element.dispatchEvent(new Event('input', { bubbles: true }))
  element.dispatchEvent(new Event('change', { bubbles: true }))
  return null
}

export async function checkProjectInBrowser(page: WebContents, address: string, checks: BrowserCheck[]): Promise<TestRun> {
  const results: TestRun['results'] = []
  for (const { name, steps } of checks) {
    let timer: ReturnType<typeof setTimeout>
    try {
      const error = await Promise.race([
        (async () => {
          await page.session.clearStorageData({ origin: address })
          await page.loadURL(address)
          for (const step of steps) {
            const failure: string | null = await page.executeJavaScriptInIsolatedWorld(1000, [{
              code: `(${browserStep.toString()})(${JSON.stringify(step)})`,
            }])
            if (failure) return failure
          }
          return null
        })(),
        new Promise<never>((_, reject) => {
          timer = setTimeout(() => reject(new Error('Browser check timed out')), 5000)
        }),
      ])
      results.push({ name, ok: error === null, ...(error ? { error } : {}) })
    } catch (error) {
      return { results, compileError: String(error.message || error), exitCode: 1 }
    } finally {
      clearTimeout(timer)
    }
  }
  return { results, exitCode: results.every(({ ok }) => ok) ? 0 : 1 }
}
