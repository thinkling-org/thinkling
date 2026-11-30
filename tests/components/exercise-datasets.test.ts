// @vitest-environment jsdom

import { enableAutoUnmount, mount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import ExerciseDatasets from '../../src/components/exercises/ExerciseDatasets.vue'
import { CSV_PREVIEW_PAGE_SIZE, MAX_CSV_PREVIEW_SIZE } from '../../src/lib/csv.ts'

enableAutoUnmount(afterEach)

const nativeDialog = Object.getOwnPropertyDescriptors(HTMLDialogElement.prototype)
beforeEach(() => {
  // jsdom has no modal top layer. The browser suite tests the real dialog.
  Object.defineProperties(HTMLDialogElement.prototype, {
    showModal: { configurable: true, value(this: HTMLDialogElement) { this.open = true } },
    close: { configurable: true, value(this: HTMLDialogElement) { this.open = false } },
  })
})
afterEach(() => {
  for (const method of ['showModal', 'close'] as const) {
    if (nativeDialog[method]) Object.defineProperty(HTMLDialogElement.prototype, method, nativeDialog[method])
    else Reflect.deleteProperty(HTMLDialogElement.prototype, method)
  }
})

describe('attached dataset preview', () => {
  it('only offers supported files and shows statistics on demand for a one-column sample', async () => {
    const wrapper = mount(ExerciseDatasets, { props: { files: [
      { path: 'train.py', content: 'print(1)' },
      { path: 'oversized.csv', content: 'x'.repeat(MAX_CSV_PREVIEW_SIZE + 1) },
      { path: 'targets.CSV', content: 'target\n2\n4\n' },
    ] } })
    const previews = wrapper.findAll('button[aria-haspopup="dialog"]')
    expect(previews).toHaveLength(1)
    expect(previews[0].text()).toContain('Rows 2 · Columns 1')
    await previews[0].trigger('click')
    const dialog = wrapper.get('dialog')
    expect(dialog.element.open).toBe(true)
    expect(dialog.get('h2').text()).toBe('targets.CSV')
    expect(dialog.findAll('tbody td').map((cell) => cell.text())).toEqual(['1', '2', '2', '4'])
    expect(dialog.text()).not.toContain('Correlation')
    expect(dialog.find('[aria-label="Next page"]').exists()).toBe(false)
    expect(dialog.find('[role="img"]').exists()).toBe(false)

    await dialog.findAll('[role="radio"]').find((option) => option.text() === 'Statistics')!.trigger('click')
    expect(dialog.get('[role="img"]').attributes('aria-label')).toBe('Histogram of target')
    expect(dialog.text()).toContain('median 3')
    await dialog.findAll('button').find((button) => button.text() === 'Done')!.trigger('click')
    expect(dialog.element.open).toBe(false)
  })

  it('pages through a longer dataset and resets the page when another file opens', async () => {
    const rows = Array.from({ length: CSV_PREVIEW_PAGE_SIZE + 1 }, (_, i) => `${i},north`)
    const wrapper = mount(ExerciseDatasets, { props: { files: [
      { path: 'houses.csv', content: ['area,district', ...rows].join('\n') },
      { path: 'other.csv', content: 'area,district\n40,south\n' },
    ] } })
    const previews = wrapper.findAll('button[aria-haspopup="dialog"]')
    await previews[0].trigger('click')
    const dialog = wrapper.get('dialog')
    const next = dialog.get<HTMLButtonElement>('[aria-label="Next page"]')
    expect(dialog.findAll('tbody tr')).toHaveLength(CSV_PREVIEW_PAGE_SIZE)
    await next.trigger('click')
    expect(next.element.disabled).toBe(true)
    expect(dialog.findAll('tbody td').map((cell) => cell.text())).toEqual(['17', '16', 'north'])
    await dialog.get('[aria-label="Previous page"]').trigger('click')
    expect(dialog.findAll('tbody tr')).toHaveLength(CSV_PREVIEW_PAGE_SIZE)
    await next.trigger('click')
    await dialog.get('[aria-label="Close"]').trigger('click')
    expect(dialog.element.open).toBe(false)

    await previews[1].trigger('click')
    expect(dialog.get('h2').text()).toBe('other.csv')
    expect(dialog.findAll('tbody td').map((cell) => cell.text())).toEqual(['1', '40', 'south'])
  })
})
