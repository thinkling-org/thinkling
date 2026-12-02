// @vitest-environment jsdom

import { enableAutoUnmount, mount } from '@vue/test-utils'
import { afterEach, describe, expect, it } from 'vitest'
import CodeTaskBrief from '../../src/components/exercises/CodeTaskBrief.vue'
import { configureLocale } from '../../src/lib/i18n.ts'
import type { Exercise } from '../../src/domain.ts'

enableAutoUnmount(afterEach)
afterEach(() => configureLocale(() => 'en'))

function render(fields: Partial<Exercise> = {}, language = 'python') {
  configureLocale(() => 'en')
  const exercise: Exercise = { id: 'task', type: 'code', stage: 'check', prompt: 'Complete the task.', ...fields }
  return mount(CodeTaskBrief, { props: { exercise, language, fileName: 'main.py' } })
}

describe('task content from lesson data', () => {
  it('does not guess output from code identifiers mentioned in prose', () => {
    const wrapper = render({ requirements: ['Print `total` with `print()`.'] })
    expect(wrapper.find('.out').exists()).toBe(false)
    expect(wrapper.get('.reqs').text()).toBe('Print total with print().')
  })

  it('displays explicit expected output exactly, independently of the requirement language', () => {
    const expectedOutput = '  Łódź\n'
    const wrapper = render({ requirements: ['Affichez le résultat.'], expectedOutput }, 'go')
    expect(wrapper.get('.out').element.textContent).toBe(`›${expectedOutput}`)
  })

  it('keeps the reference solution hidden until it is revealed', () => {
    const wrapper = render({ solution: 'print(f"{sum(values)}")' })
    expect(wrapper.text()).not.toContain('sum()')
  })

  it('uses the syntax of each file in a reference solution', async () => {
    const wrapper = render({ solutionFiles: [
      { path: 'resources/views/books.blade.php', content: '@if ($books)\n<p>{{ $books->count() }}</p>\n@endif' },
      { path: 'src/BookList.jsx', content: 'const list = <strong>Books</strong>' },
      { path: 'src/BookTitle.tsx', content: 'const title: string = "Books";\nconst heading = <h1>{title}</h1>' },
    ] }, 'php')
    await wrapper.setProps({ showSolution: true })

    const [blade, jsx, tsx] = wrapper.findAll('.sol .cb')
    expect(blade.get('.hljs-template-tag').text()).toBe('@if')
    expect(blade.get('.hljs-variable').text()).toBe('$books')
    expect(jsx.get('.hljs-keyword').text()).toBe('const')
    expect(jsx.get('.hljs-name').text()).toBe('strong')
    expect(tsx.get('.hljs-built_in').text()).toBe('string')
    expect(tsx.get('.hljs-name').text()).toBe('h1')
  })

  it('leaves out the standalone example, toolbox and environment instructions', () => {
    const wrapper = render({
      runtime: 'docker',
      testCommand: 'python tests/run.py',
      example: 'Print a sample value.',
      toolbox: [{ name: 'print()', description: 'Print the supplied value.' }],
      requirements: ['Return the supplied value.'],
    })
    expect(wrapper.text()).toContain('0 / 1')
    expect(wrapper.text()).not.toContain('Print a sample value.')
    expect(wrapper.text()).not.toContain('print()')
    expect(wrapper.text()).not.toContain('python tests/run.py')
  })
})
