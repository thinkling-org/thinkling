// @vitest-environment jsdom

import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import SandboxIDE from '../../src/components/SandboxIDE.vue'
import { sandbox } from '../../src/lib/sandbox.ts'

vi.mock('../../src/lib/sandbox.ts', () => ({ sandbox: { open: vi.fn(), files: vi.fn(), read: vi.fn(), create: vi.fn(), write: vi.fn(), run: vi.fn() } }))
vi.mock('../../src/lib/sfx.ts', () => ({ play: vi.fn(), prepareSfx: vi.fn() }))
vi.mock('../../src/components/CodeEditor.vue', () => ({ default: { props: ['modelValue'], template: '<textarea :value="modelValue" />' } }))
vi.mock('../../src/components/Terminal.vue', () => ({ default: { setup: () => () => null } }))
enableAutoUnmount(afterEach)

const files = [
  { path: 'housing.csv', dir: false, size: 40, mtime: 1 },
  { path: 'tests/run.py', dir: false, size: 10, mtime: 1 },
  { path: 'train.py', dir: false, size: 10, mtime: 1 },
]
const run = {
  results: [], exitCode: 0, output: 'Iteration 1, loss = 0.9\nIteration 2, loss = 0.4\nR2 0.87\n',
  artifacts: {
    figures: [{ name: '01', src: 'data:image/png;base64,AAAA' }],
    training: [],
    metrics: { r2: 0.8712 },
    tables: [{ name: 'head', csv: 'area,price\n50,300\n70,420\n' }, { name: 'target', csv: 'target\n2\n4\n' }],
  },
}

beforeEach(() => {
  vi.resetAllMocks()
  localStorage.clear()
  vi.mocked(sandbox.files).mockResolvedValue(files)
  vi.mocked(sandbox.read).mockImplementation(async (_ws, path) => ({ content: path === 'housing.csv' ? 'area,rooms,price\n50,2,300\n70,3,420\n90,3,520\n' : 'print(1)', mtime: 1 }))
  vi.mocked(sandbox.run).mockResolvedValue(run)
})

async function render({ language = 'python-ml', scriptCommand = 'python --' } = {}) {
  vi.mocked(sandbox.open).mockResolvedValue({
    env: 'Python 3.12', files, scriptCommand,
  })
  const wrapper = mount(SandboxIDE, { props: { wsId: 'lesson', language, mainFile: 'train.py', testCommand: 'python tests/run.py', testPaths: ['tests/run.py'] } })
  await flushPromises()
  return wrapper
}
const tab = (wrapper, label: string) => wrapper.findAll('.ptabs [role="tab"]').find((t) => t.text().startsWith(label))

describe('machine learning IDE', () => {
  it('uses the script capability for the run button, result tabs and ready style', async () => {
    const noScript = await render({ scriptCommand: '' })
    expect(noScript.find('.run-script').exists()).toBe(false)
    expect(noScript.classes()).not.toContain('script-ready')
    const wrapper = await render({ language: 'python' })
    expect(wrapper.classes()).toContain('script-ready')
    expect(wrapper.findAll('.ptabs [role="tab"]').map((t) => t.text())).toEqual(['Terminal', 'Tests', 'Output', 'Charts', 'Training', 'Data', 'Review Claude'])
    expect(wrapper.get('.run-script').text()).toContain('Run train.py')
    expect(wrapper.get('.run-script').classes()).toContain('btn-ghost-green')
    expect(wrapper.get('button[title="housing.csv"]').classes()).toContain('csv')
    expect(wrapper.get('button[title="train.py"]').classes()).not.toContain('csv')
  })

  it('runs the script with artifacts and shows figures, scores and the training curve', async () => {
    const wrapper = await render()
    await wrapper.get('.run-script').trigger('click'); await flushPromises()
    expect(sandbox.run).toHaveBeenCalledWith('lesson', 'python -- \'train.py\'', { artifacts: true })
    // A successful run with figures opens the Charts tab.
    expect(wrapper.get('.ml-charts img').attributes('src')).toBe('data:image/png;base64,AAAA')
    expect(wrapper.get('.ml-charts .metric').text()).toContain('r2')
    expect(wrapper.get('.ml-charts .metric output').text()).toBe('0.8712')

    await tab(wrapper, 'Training').trigger('click')
    // Nothing was logged with thinkling.log, so the curve comes from scikit-learn's verbose output.
    expect(wrapper.get('.ml-training .metric dt').text()).toBe('loss')
    expect(wrapper.get('.ml-training .metric dd').text()).toBe('0.4')

    await tab(wrapper, 'Output').trigger('click')
    expect(wrapper.get('.raw').text()).toContain('R2 0.87')
  })

  it('compares logged training and validation loss on one plot and marks the best validation point', async () => {
    vi.mocked(sandbox.run).mockResolvedValue({
      ...run,
      artifacts: {
        ...run.artifacts,
        figures: [],
        training: [0.5, 0.4, 0.55, 0.7].map((val_loss, i) => ({ epoch: i + 1, loss: 0.8 - i * 0.2, val_loss })),
      },
    })
    const wrapper = await render()
    await tab(wrapper, 'Training').trigger('click')
    await wrapper.get('.run-script').trigger('click')
    await flushPromises()

    const plot = wrapper.get('svg[aria-label="Training and validation loss"]')
    expect(plot.findAll('.curve')).toHaveLength(2)
    expect(plot.get('.best title').text()).toBe('Best validation point: 2')
    expect(plot.find('.risk-zone').exists()).toBe(true)
    expect(wrapper.get('.ml-training').text()).toContain('Possible overfitting')
  })

  it('previews CSV files and run tables with statistics', async () => {
    const wrapper = await render()
    await tab(wrapper, 'Data').trigger('click'); await flushPromises()
    expect(sandbox.read).toHaveBeenCalledWith('lesson', 'housing.csv')
    expect(wrapper.get('.ml-data').text()).toContain('Rows 3 · Columns 3')
    await wrapper.findAll('.ml-data [role="radio"]').find((b) => b.text() === 'Statistics').trigger('click')
    await wrapper.findAll('.ml-data .link-btn')[0].trigger('click')
    expect(wrapper.get('.ml-data .hist').text()).toContain('median 70')

    await wrapper.get('.run-script').trigger('click'); await flushPromises()
    await tab(wrapper, 'Data').trigger('click')
    await wrapper.get('.ml-data select').setValue('table:0'); await flushPromises()
    expect(wrapper.get('.ml-data').text()).toContain('Rows 2 · Columns 2')

    await wrapper.findAll('.ml-data [role="radio"]').find((option) => option.text() === 'Correlation').trigger('click')
    await wrapper.get('.ml-data select').setValue('table:1'); await flushPromises()
    expect(wrapper.get('.ml-data [role="radio"][aria-checked="true"]').text()).toBe('Table')
    expect(wrapper.get('.ml-data table').text()).toContain('target')
    expect(wrapper.get('.ml-data').text()).not.toContain('Correlation')
  })

  it('ignores a stale file error after the learner switches to a table', async () => {
    const wrapper = await render()
    await wrapper.get('.run-script').trigger('click'); await flushPromises()
    const pending = Promise.withResolvers<{ content: string; mtime: number }>()
    vi.mocked(sandbox.read).mockReturnValueOnce(pending.promise)
    await tab(wrapper, 'Data').trigger('click')
    await wrapper.get('.ml-data select').setValue('table:0'); await flushPromises()
    expect(wrapper.get('.ml-data').text()).toContain('Rows 2 · Columns 2')
    pending.reject(new Error('Old file failed')); await flushPromises()
    expect(wrapper.get('.ml-data').text()).toContain('Rows 2 · Columns 2')
    expect(wrapper.get('.ml-data').text()).not.toContain('Old file failed')
  })
})
