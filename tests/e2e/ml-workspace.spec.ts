import { test, expect } from './support/fixtures.ts'
import { learningState } from './support/data.ts'

const script = `import pandas as pd
import thinkling
from sklearn.model_selection import train_test_split
from sklearn.neural_network import MLPRegressor
from sklearn.preprocessing import StandardScaler
from sklearn.metrics import mean_squared_error

df = pd.read_csv("housing.csv")
X = df[["area", "rooms", "year"]]
y = df["price"] / 100_000
X_train, X_val, y_train, y_val = train_test_split(X, y, random_state=42)
scaler = StandardScaler().fit(X_train)
X_train, X_val = scaler.transform(X_train), scaler.transform(X_val)

model = MLPRegressor(hidden_layer_sizes=(64, 32), random_state=42)
for epoch in range(1, 101):
    model.partial_fit(X_train, y_train)
    loss = mean_squared_error(y_train, model.predict(X_train))
    val_loss = mean_squared_error(y_val, model.predict(X_val))
    thinkling.log(epoch=epoch, loss=loss, val_loss=val_loss)
`

const districts = ['Wola', 'Mokotów', 'Ursynów', 'Praga', 'Bemowo', 'Śródmieście']
const rows = Array.from({ length: 500 }, (_, i) => {
  const area = Math.round(25 + ((i * 137) % 509 / 508) ** 2 * 100)
  const rooms = Math.max(1, Math.round(area / 23))
  const year = 1970 + (i * 13) % 55
  const district = (i * 7) % districts.length
  const price = area * (4600 + district * 540) + (year - 1970) * 1500 + (i * 3221) % 25_000
  return [area, rooms, year, districts[district], price].join(',')
})
const csv = ['area,rooms,year,district,price', ...rows].join('\n')
const files = [{ path: 'train.py', content: script }, { path: 'housing.csv', content: csv }]

function mlLesson() {
  const state = learningState({
    intro: { outcome: 'Wytrenujesz model regresji.', relevance: 'Ocenisz model na nowych danych.', focus: 'Porównasz błędy treningu i walidacji.' },
    flashcards: [],
    exercises: [{
      id: 'ml-housing', type: 'code', stage: 'check', title: 'Wytrenuj model ceny mieszkań',
      prompt: 'Na podstawie powierzchni, liczby pokoi i roku budowy przewidź cenę mieszkania. Porównaj błędy na zbiorze treningowym i walidacyjnym.',
      codeLanguage: 'python', fileName: 'train.py', environment: 'python-ml', runtime: 'docker', files,
      testCommand: 'python tests/check.py',
      testFiles: [{ path: 'tests/check.py', content: 'import pandas as pd\nassert len(pd.read_csv("housing.csv")) == 500\n' }],
      requirements: ['Wczytaj `housing.csv`.', 'Podziel dane na trening i walidację.', 'Zaloguj błąd na obu zbiorach.'],
    }],
  })
  state.settings.locale = 'pl'
  state.plan!.language = 'python'
  state.plan!.domain = 'machine-learning'
  state.plan!.modules[0].lessons[0].title = 'Model ceny mieszkań'
  state.plan!.modules[0].lessons[0].kind = 'test'
  return state
}

test('an attached CSV opens directly from the exercise while Docker is offline', async ({ page, app }) => {
  await app.seed(mlLesson())
  let datasetRequests = 0
  await page.route(/\/api\/sandbox\/ml-housing\/file\?/, (route) => {
    datasetRequests++
    return route.abort()
  })
  await page.goto('/lesson/first')
  await page.getByRole('button', { name: /Otwórz lekcję mimo to/ }).click()
  await page.getByRole('button', { name: 'Rozpocznij sprawdzian' }).click()
  const preview = page.getByRole('button', { name: /housing\.csv.*Podgląd/ })
  await preview.click()

  const dialog = page.getByRole('dialog', { name: 'housing.csv' })
  await expect(dialog).toBeVisible()
  await expect(dialog).toContainText('500 wierszy × 5 kolumn')
  await dialog.getByRole('button', { name: /^price/ }).click()
  await expect(dialog.getByRole('img', { name: /price/ })).toBeVisible()
  await dialog.getByRole('button', { name: 'Następna strona' }).click()
  await expect(dialog.getByRole('status')).toContainText('17–32')
  expect(datasetRequests).toBe(0)
  expect(await app.calls()).toEqual([])

  await page.keyboard.press('Escape')
  await expect(dialog).not.toBeVisible()
  await expect(preview).toBeFocused()

  await page.setViewportSize({ width: 390, height: 844 })
  await preview.click()
  expect((await dialog.boundingBox())!.width).toBeLessThan(390)
  await dialog.getByRole('button', { name: 'Zamknij', exact: true }).click()
  await expect(dialog).not.toBeVisible()
})

test('the ML IDE shows matched loss curves and reuses the dataset preview in the Data tab', async ({ page, app }) => {
  await app.seed(mlLesson())
  await page.setViewportSize({ width: 1580, height: 1050 })
  const entries = files.map(({ path, content }) => ({ path, dir: false, size: Buffer.byteLength(content), mtime: 1 }))
  await page.route('**/api/sandbox/status', (route) => route.fulfill({ json: { available: true } }))
  await page.route('**/api/sandbox/open', (route) => route.fulfill({
    contentType: 'application/x-ndjson',
    body: JSON.stringify({ type: 'done', data: { env: 'Python 3.12 · python-ml', files: entries, scriptCommand: 'python --' } }) + '\n',
  }))
  await page.route('**/api/sandbox/ml-housing/files', (route) => route.fulfill({ json: entries }))
  await page.route(/\/api\/sandbox\/ml-housing\/file\?/, (route) => {
    const path = new URL(route.request().url()).searchParams.get('path')
    return route.fulfill({ json: { content: files.find((file) => file.path === path)?.content ?? '', mtime: 1 } })
  })
  await page.routeWebSocket('**/api/sandbox/ml-housing/term', () => {})
  await page.route('**/api/sandbox/ml-housing/run', (route) => route.fulfill({
    json: {
      results: [], exitCode: 0, output: '',
      artifacts: {
        figures: [], tables: [], metrics: {},
        training: Array.from({ length: 100 }, (_, i) => ({
          epoch: i + 1,
          loss: 0.031 + 0.9 * Math.exp(-(i + 1) / 17),
          val_loss: 0.14 + 0.9 * Math.exp(-(i + 1) / 18) + Math.max(0, i + 1 - 49) * 0.0035,
        })),
      },
    },
  }))
  await page.goto('/lesson/first')
  await page.getByRole('button', { name: 'Rozpocznij sprawdzian' }).click()
  await page.getByRole('button', { name: /Uruchom train\.py/ }).click()
  const plot = page.getByRole('img', { name: 'Błąd treningowy i walidacyjny' })
  await expect(plot.locator('.curve')).toHaveCount(2)
  await expect(page.getByText('Możliwe przeuczenie')).toBeVisible()

  await page.getByRole('tab', { name: 'Dane' }).click()
  await expect(page.getByRole('combobox', { name: 'Zbiór danych' })).toHaveValue('file:housing.csv')
  await expect(page.getByRole('columnheader', { name: 'price' })).toBeVisible()
  await page.getByRole('button', { name: /housing\.csv.*Podgląd/ }).click()
  const dialog = page.getByRole('dialog', { name: 'housing.csv' })
  await dialog.getByRole('button', { name: /^price/ }).click()
  await expect(dialog.getByRole('img', { name: /price/ })).toBeVisible()
})
