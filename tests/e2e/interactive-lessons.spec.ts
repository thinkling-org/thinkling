import type { Exercise } from '../../src/domain.ts'
import { test, expect } from './support/fixtures.ts'
import { assessment, card, learningState } from './support/data.ts'

test('regression uses a side panel on desktop and stacks it on narrow screens', async ({ page, app }) => {
  const saved = learningState({
    intro: { outcome: 'Fit a line.', relevance: 'Predict a price.', focus: 'Observe the prediction errors.' },
    flashcards: [],
    exercises: [{
      id: 'regression', type: 'learn', stage: 'learn', title: 'Dopasuj prostą do cen mieszkań',
      prompt: 'Przesuwaj suwaki i obserwuj, jak zmienia się błąd prognozy.',
      visualization: {
        type: 'linear-regression', instruction: 'Zmień najpierw nachylenie prostej. Włącz kwadraty błędów, żeby zobaczyć ich wpływ na MSE.',
        xLabel: 'Powierzchnia [m²]', yLabel: 'Cena [tys. zł]',
        points: [[20, 190], [30, 220], [40, 290], [50, 320], [60, 390], [70, 420]].map(([x, y]) => ({ x, y })),
      },
    }],
  })
  saved.settings.locale = 'pl'
  await app.seed(saved)
  await page.setViewportSize({ width: 1440, height: 960 })
  await page.goto('/lesson/first')
  await page.getByRole('button', { name: 'Zacznij naukę' }).click()
  const chart = page.getByRole('img', { name: /Wykres dopasowania/ })
  const slope = page.getByRole('slider', { name: 'Nachylenie' })
  const mse = page.getByLabel('Średni kwadrat błędu', { exact: true })
  await expect(mse).toBeVisible()
  const initial = await mse.innerText()
  await expect.poll(async () => (await chart.boundingBox())!.width).toBeGreaterThan(720)
  expect((await slope.boundingBox())!.x).toBeGreaterThan((await chart.boundingBox())!.x + (await chart.boundingBox())!.width)
  await page.getByRole('button', { name: 'Pokaż kwadraty błędów' }).click()
  await expect(page.getByRole('button', { name: 'Pokaż kwadraty błędów' })).toHaveAttribute('aria-pressed', 'true')
  await page.getByRole('button', { name: 'Pokaż najlepsze dopasowanie' }).click()
  await expect(mse).not.toHaveText(initial)

  await page.setViewportSize({ width: 390, height: 844 })
  await expect.poll(async () => (await slope.boundingBox())!.y).toBeGreaterThan((await chart.boundingBox())!.y + (await chart.boundingBox())!.height)
  expect((await slope.boundingBox())!.y).toBeLessThan((await mse.boundingBox())!.y)
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390)
})

function assessmentState(exercises: Exercise[]) {
  const saved = learningState({ ...assessment, exercises })
  saved.plan!.modules[0].lessons[0].kind = 'test'
  return saved
}

test('a planned interactive task is generated and graded in the assessment', async ({ page, app }) => {
  const saved = assessmentState([])
  Object.assign(saved.plan!.modules[0].lessons[0], { activity: 'interactive', blocks: ['step-ordering'] })
  delete saved.lessons.first
  await app.seed(saved)
  await app.ai({ lesson: { data: {
    intro: assessment.intro,
    flashcards: [],
    exercises: [],
    activityCard: {
      type: 'interactive', stage: 'check', prompt: 'Order the request steps.', explanation: 'Validate before saving.',
      interaction: { type: 'step-ordering', steps: ['Read', 'Validate', 'Save'].map((text) => ({ text, indent: 0 })) },
    },
  } } })

  await page.goto('/lesson/first')
  await page.getByRole('button', { name: 'Start assessment' }).click()
  const bank = page.getByRole('group', { name: 'Blocks to arrange' })
  for (const step of ['Read', 'Validate', 'Save']) await bank.getByRole('button', { name: step, exact: true }).click()
  await page.getByRole('button', { name: 'Check', exact: true }).click()
  await expect(page.getByText('Great work!', { exact: true })).toBeVisible()
  expect((await app.calls()).map(({ task }) => task)).toEqual(['lesson'])
})

test('decision boundary changes accuracy and keeps the controls below the chart on mobile', async ({ page, app }) => {
  await app.seed(learningState({
    ...assessment,
    exercises: [{
      id: 'boundary', type: 'learn', stage: 'learn', title: 'Separate two classes',
      prompt: 'Rotate the line until it separates the groups.',
      visualization: {
        type: 'decision-boundary', instruction: 'Change the angle and offset.',
        xLabel: 'Message length', yLabel: 'Links', negativeLabel: 'Regular', positiveLabel: 'Spam',
        points: [
          ...[[1, 1], [2, 2.5], [3, 1.5], [2.5, 5]].map(([x, y]) => ({ x, y, label: 0 })),
          ...[[6, 1], [7, 2.8], [8, 2], [9, 5]].map(([x, y]) => ({ x, y, label: 1 })),
        ],
      },
    }],
  }))
  await page.setViewportSize({ width: 1440, height: 960 })
  await page.goto('/lesson/first')
  await page.getByRole('button', { name: 'Start learning' }).click()
  const block = page.getByRole('region', { name: 'Decision boundary', exact: true })
  const plot = block.getByRole('img')
  const angle = block.getByRole('slider', { name: 'Boundary angle' })
  await expect(plot).toBeVisible()
  expect((await angle.boundingBox())!.x).toBeGreaterThan((await plot.boundingBox())!.x + (await plot.boundingBox())!.width)
  await expect(block.getByText('4 of 8 wrong')).toBeVisible()
  await angle.press('Home')
  await expect(block.getByText('0 of 8 wrong')).toBeVisible()
  await block.getByRole('button', { name: 'Start over' }).click()
  await expect(block.getByText('4 of 8 wrong')).toBeVisible()

  await page.setViewportSize({ width: 390, height: 844 })
  await expect.poll(async () => (await angle.boundingBox())!.y).toBeGreaterThan((await plot.boundingBox())!.y + (await plot.boundingBox())!.height)
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390)
})

test('gradient descent reveals the numeric step after the prediction and supports free stepping', async ({ page, app }) => {
  await app.seed(learningState({
    ...assessment,
    exercises: [{
      id: 'descent', type: 'learn', stage: 'learn', title: 'Follow the loss curve',
      prompt: 'Predict what the first step will do.',
      visualization: {
        type: 'gradient-descent', instruction: 'Compare different learning rates.',
        parameterLabel: 'w', curvature: 1, minimum: 3, floor: 1, start: 0, learningRate: 0.3,
      },
    }],
  }))
  await page.setViewportSize({ width: 1440, height: 960 })
  await page.goto('/lesson/first')
  await page.getByRole('button', { name: 'Start learning' }).click()
  const block = page.getByRole('region', { name: 'Gradient descent', exact: true })
  const plot = block.getByRole('img')
  const rate = block.getByRole('slider', { name: 'Learning rate η' })
  await expect(rate).toHaveAttribute('aria-valuetext', '0.3')
  expect((await rate.boundingBox())!.x).toBeGreaterThan((await plot.boundingBox())!.x + (await plot.boundingBox())!.width)
  await expect(block.getByText(/= 1\.8$/)).toHaveCount(0)
  await block.getByRole('button', { name: 'Gets closer to the minimum' }).click()
  await expect(block.getByText('right: 1 / 1')).toBeVisible()
  await expect(block.getByText(/= 1\.8$/)).toBeVisible()
  await expect(plot).toHaveAccessibleName(/Step 1: w = 1\.8/)
  await block.getByRole('button', { name: 'Predict each step' }).click()
  await block.getByRole('button', { name: 'Step →' }).click()
  await expect(plot).toHaveAccessibleName(/Step 2: w = 2\.52/)

  await page.setViewportSize({ width: 390, height: 844 })
  await expect.poll(async () => (await rate.boundingBox())!.y).toBeGreaterThan((await plot.boundingBox())!.y + (await plot.boundingBox())!.height)
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390)
})

test('answering the precision question unlocks the threshold without submitting the exercise', async ({ page, app }) => {
  await app.seed(assessmentState([{
    id: 'threshold', type: 'interactive', stage: 'check', prompt: 'Adjust the spam filter.',
    interaction: {
      type: 'confusion-matrix', positiveLabel: 'Spam', negativeLabel: 'Regular',
      positives: [0.95, 0.9, 0.8, 0.7, 0.6, 0.4], negatives: [0.1, 0.2, 0.3, 0.45, 0.65, 0.05],
      threshold: 0.5, minRecall: 0.65, minPrecision: 1,
    },
  }]))
  await page.setViewportSize({ width: 1440, height: 960 })
  await page.goto('/lesson/first')
  await page.getByRole('button', { name: 'Start assessment' }).click()
  const block = page.getByRole('region', { name: 'Confusion matrix', exact: true })
  const check = page.getByRole('button', { name: 'Check', exact: true })
  const slider = block.getByRole('slider', { name: 'Decision threshold' })
  const plot = block.getByRole('img')
  await expect(slider).toBeDisabled()
  await expect(check).toBeDisabled()
  expect((await slider.boundingBox())!.x).toBeGreaterThan((await plot.boundingBox())!.x + (await plot.boundingBox())!.width)
  await expect(block.getByText('The model flagged 6 as “Spam”. What is its precision?')).toBeVisible()
  await block.getByRole('button', { name: '50%', exact: true }).click()
  await expect(block.getByText('Precision is 83.3%. Of the 6 flagged examples, 5 are true positives.')).toBeVisible()
  await expect(slider).toBeEnabled()
  await expect(check).toBeDisabled()

  await page.setViewportSize({ width: 390, height: 844 })
  await expect.poll(async () => (await slider.boundingBox())!.y).toBeGreaterThan((await block.getByRole('table').boundingBox())!.y)
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390)
  await slider.fill('0.7')
  await expect(check).toBeEnabled()
  await check.click()
  await expect(page.getByText('Great work!', { exact: true })).toBeVisible()
  expect(await app.calls()).toEqual([])
})

for (const correct of [true, false]) {
  test(`interactive ordering grades a ${correct ? 'correct' : 'wrong'} answer without AI`, async ({ page, app }) => {
    const exercise: Exercise = {
      id: 'order', type: 'interactive', stage: 'check', prompt: 'Order the request steps.', explanation: 'Validate before saving.',
      interaction: { type: 'step-ordering', steps: ['Read', 'Validate', 'Save'].map((text) => ({ text, indent: 0 })) },
    }
    await app.seed(assessmentState([exercise]))
    await page.goto('/lesson/first')
    await page.getByRole('button', { name: 'Start assessment' }).click()
    const check = page.getByRole('button', { name: 'Check', exact: true })
    await expect(check).toBeDisabled()
    const bank = page.getByRole('group', { name: 'Blocks to arrange' })
    for (const text of correct ? ['Read', 'Validate', 'Save'] : ['Read', 'Save', 'Validate']) {
      await bank.getByRole('button', { name: text, exact: true }).click()
    }
    await check.click()
    await expect(page.getByText(correct ? 'Great work!' : 'Incorrect', { exact: true })).toBeVisible()
    await expect.poll(async () => (await app.saved()).stats.history.length).toBe(1)
    expect((await app.saved()).stats.history[0].score).toBe(correct ? 1 : 1 / 3)
    expect(await app.calls()).toEqual([])
    await page.getByRole('button', { name: correct ? 'Continue' : 'Got it', exact: true }).click()
    await expect(page.getByRole('heading', { name: 'Lesson complete!' })).toBeVisible()
  })
}

test('a cached exercise with a missing extension can be skipped without grading', async ({ page, app }) => {
  await app.seed(assessmentState([{
    id: 'missing', type: 'interactive', stage: 'check', prompt: 'Use the unavailable extension.', interaction: { type: 'example/missing' },
  }]))
  await page.goto('/lesson/first')
  await page.getByRole('button', { name: 'Start assessment' }).click()
  await expect(page.getByRole('note')).toContainText('example/missing')
  await expect(page.getByText('Skipped', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Continue', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Lesson complete!' })).toBeVisible()
  expect((await app.saved()).stats.history).toEqual([])
})

test('code trace can be generated, stepped through and closed', async ({ page, app }) => {
  const choice = { ...assessment.exercises[0], code: 'const result = 2 * 3;\nconsole.log(result);', codeLanguage: 'javascript' }
  await app.seed(assessmentState([choice]))
  await app.ai({ trace: { data: {
    takeaway: 'The function returns six.', steps: [
      { line: 1, title: 'Compute', say: 'Multiply two by three.', printed: [], outOfScope: [], memoryChanges: [{ name: 'result', kind: 'number', value: '6' }] },
      { line: 2, title: 'Print', say: 'Print the result.', printed: ['6'], outOfScope: [], memoryChanges: [] },
    ],
  } } })
  await page.goto('/lesson/first')
  await page.getByRole('button', { name: 'Start assessment' }).click()
  await page.getByRole('radio', { name: /6/ }).click()
  await page.getByRole('button', { name: 'Check', exact: true }).click()
  await page.locator('summary').filter({ hasText: 'More actions' }).click()
  await page.getByRole('button', { name: 'Trace the code', exact: true }).click()
  await expect(page.getByRole('heading', { name: "Let's trace it together" })).toBeVisible()
  const trace = page.getByRole('region', { name: 'Code trace', exact: true })
  await trace.getByRole('button', { name: 'Next step', exact: true }).click()
  await expect(trace.getByText('The function returns six.', { exact: true })).toBeVisible()
  await expect(trace.getByRole('region', { name: 'Output' })).toContainText('6')
  await trace.getByRole('button', { name: 'Back to the question', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'What is two times three?' })).toBeVisible()
  expect((await app.calls()).find((call) => call.task === 'trace')?.args).toEqual(expect.arrayContaining(['--effort', 'low']))
})

for (const provider of ['claude', 'codex'] as const) {
  test(`reports token counts supplied by the ${provider} adapter separately from payload bytes`, async ({ request, app }) => {
    const response = await request.post(`${app.url}/api/ai/ping`, { data: { provider } })
    expect(response.ok()).toBe(true)
    const done = (await response.text()).trim().split('\n').map((line) => JSON.parse(line)).at(-1)
    expect(done).toMatchObject({ type: 'done', data: { ok: true }, usage: {
      promptBytes: expect.any(Number), systemBytes: expect.any(Number), schemaBytes: expect.any(Number),
      outputBytes: expect.any(Number),
      tokens: {
        inputTokens: 120, outputTokens: 25,
        ...(provider === 'codex' ? { cachedInputTokens: 40, reasoningTokens: 5 } : { cachedInputTokens: 30, cacheWriteTokens: 10 }),
      },
    } })
  })
}

test('replaying a completed lesson adds the replay bonus to exercise XP and keeps the deck', async ({ page, app }) => {
  const saved = assessmentState([assessment.exercises[0]])
  saved.plan!.modules[0].lessons[0].status = 'done'
  saved.plan!.modules[0].lessons[1].status = 'current'
  saved.stats.xp = 100
  saved.flashcards = [card('existing')]
  await app.seed(saved)
  await page.goto('/path')
  await page.getByRole('button', { name: /Returning values, completed/ }).click()
  await page.getByRole('button', { name: 'Review +5 XP' }).click()
  await page.getByRole('button', { name: 'Start assessment' }).click()
  await page.getByRole('radio', { name: /6/ }).click()
  await page.getByRole('button', { name: 'Check', exact: true }).click()
  await page.getByRole('button', { name: 'Continue', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Lesson complete!' })).toBeVisible()
  await expect(page.getByRole('definition').filter({ hasText: /^15$/ })).toBeVisible()
  await expect.poll(async () => (await app.saved()).stats.xp).toBe(115)
  expect((await app.saved()).flashcards.map((card) => card.id)).toEqual(['existing'])
})
