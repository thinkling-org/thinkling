import { test, expect } from './support/fixtures.ts'
import { learningState, responses } from './support/data.ts'

test('creates and revises a language plan, then opens a generated runnable lesson', async ({ page, app }) => {
  const project = { toolchain: 'none', initializer: '', version: '', options: [], buildScript: '', outputDirectory: '' }
  await app.ai({
    plan: { data: { ...responses.plan.data, project } },
    refinePlan: { data: { ...responses.refinePlan.data, project } },
  })
  await page.goto('/start')
  const next = page.getByRole('button', { name: 'Continue', exact: true })
  const generate = page.getByRole('button', { name: 'Generate plan' })
  await expect(next).toBeDisabled()
  await page.getByLabel('Description of what you want to learn').fill('short')
  await expect(next).toBeDisabled()
  await page.getByLabel('Description of what you want to learn').fill('I know basic JavaScript and want to practise returning values from functions.')
  await page.getByRole('radio', { name: '15 min', exact: true }).click()
  await next.click()
  await expect(page.getByText('Practise return values', { exact: true })).toBeVisible()
  await generate.click()
  await expect(page.getByText('JavaScript foundations', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: /Module 1/ }).click()
  await expect(page.getByText('Returning values', { exact: true })).toBeVisible()
  await page.getByLabel('Revise plan').fill('Add more practice with return values.')
  await page.getByRole('button', { name: 'Submit revision' }).click()
  await expect(page.getByText('Revised JavaScript foundations', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Get started', exact: true }).click()
  await expect(page).toHaveURL(/\/path$/)
  await expect.poll(async () => (await app.saved()).plan?.title).toBe('Revised JavaScript foundations')
  await page.reload()
  await page.getByRole('button', { name: /Returning values, current/ }).click()
  await page.getByRole('button', { name: 'Start +20 XP' }).click()
  await page.getByRole('button', { name: 'Start learning' }).click()
  await expect(page.getByRole('button', { name: 'Got it' })).toBeVisible()

  await expect.poll(async () => {
    const saved = await app.saved()
    const id = saved.plan!.modules[0].lessons[0].id
    return saved.lessons[id]?.exercises.find((exercise) => exercise.stage === 'check' && exercise.type === 'code')
  }).toMatchObject({ runtime: 'browser', fileName: 'double.js', testsStatus: 'verified' })
  expect((await app.saved()).plan?.project).toBeNull()
  expect((await app.saved()).profile?.minutesPerDay).toBe(15)
  expect((await app.calls()).map((call) => call.task)).toEqual(expect.arrayContaining(['understand', 'plan', 'refinePlan', 'lesson']))
})

test('plan generation failure shows an error and retries successfully', async ({ page, app }) => {
  await app.ai({ plan: { error: 'E2E provider temporarily unavailable' } })
  await page.goto('/start')
  await page.getByLabel('Description of what you want to learn').fill('I want to practise JavaScript functions and return values.')
  await page.getByRole('button', { name: 'Continue', exact: true }).click()
  await page.getByRole('button', { name: 'Generate plan' }).click()
  await expect(page.getByText('E2E provider temporarily unavailable', { exact: true })).toBeVisible()
  await app.ai({})
  await page.getByRole('button', { name: 'Try again', exact: true }).click()
  await expect(page.getByText('JavaScript foundations', { exact: true })).toBeVisible()
})

test('failed revision preserves the existing plan', async ({ page, app }) => {
  await app.seed(learningState())
  await app.ai({ refinePlan: { error: 'E2E revision failed' } })
  await page.goto('/plan')
  await page.getByLabel('Revise plan').fill('More exercises please.')
  await page.getByRole('button', { name: 'Submit revision' }).click()
  await expect(page.getByText('E2E revision failed', { exact: true })).toBeVisible()
  await expect(page.getByText('JavaScript foundations', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'OK', exact: true }).click()
  expect((await app.saved()).plan?.title).toBe('JavaScript foundations')
})

test('weak spots can be removed and the completed plan offers next steps', async ({ page, app }) => {
  const saved = learningState()
  saved.plan!.modules[0].lessons.forEach((lesson) => { lesson.status = 'done' })
  saved.weakSpots = ['Return values']
  await app.seed(saved)
  await page.goto('/path')
  await expect(page.getByRole('heading', { name: 'Plan complete!' })).toBeVisible()
  await page.getByRole('button', { name: 'Remove Return values', exact: true }).click()
  await expect.poll(async () => (await app.saved()).weakSpots).toEqual([])
  await page.getByRole('link', { name: 'Extend plan', exact: true }).click()
  await expect(page).toHaveURL(/\/plan$/)
})
