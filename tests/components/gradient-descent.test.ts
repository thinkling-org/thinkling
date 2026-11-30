// @vitest-environment jsdom

import { enableAutoUnmount, mount } from '@vue/test-utils'
import { afterEach, describe, expect, it, vi } from 'vitest'
import GradientDescent from '../../src/blocks/gradient-descent/GradientDescent.vue'
import { BLOCK_CONTEXT } from '../../src/blocks/vue-block.ts'

enableAutoUnmount(afterEach)

const config = {
  instruction: 'Compare learning rates.', parameterLabel: 'w',
  curvature: 1, minimum: 3, floor: 1, start: 0, initialPosition: 30,
}
const plot = 'svg[role="img"]'

describe('gradient descent controls', () => {
  it('reveals the predicted step and resets the prediction score on restart', async () => {
    const wrapper = mount(GradientDescent, { props: { config } })
    const button = (text: string) => wrapper.findAll('button').find((item) => item.text() === text)!

    expect(wrapper.get('input[type="range"]').attributes('aria-valuetext')).toBe('0.3')
    expect(wrapper.get(plot).attributes('aria-label')).toContain('Step 0: w = 0')
    await button('Jumps to the other side').trigger('click')
    expect(wrapper.text()).toContain('right: 0 / 1')
    expect(wrapper.text()).toContain('Not this time')
    expect(wrapper.get(plot).attributes('aria-label')).toContain('Step 1: w = 1.8')

    await button('Gets closer to the minimum').trigger('click')
    expect(wrapper.text()).toContain('right: 1 / 2')
    await button('Start over').trigger('click')
    expect(wrapper.text()).toContain('right: 0 / 0')
    expect(wrapper.get(plot).attributes('aria-label')).toContain('Step 0: w = 0')
  })

  it('restores the learner rate, submits changes, and locks a graded exercise', async () => {
    const answer = vi.fn()
    const wrapper = mount(GradientDescent, {
      props: { config: { ...config, goal: 'converge', maxSteps: 5 }, mode: 'exercise', answer: { position: 25 } },
      global: { provide: { [BLOCK_CONTEXT]: { answer } } },
    })
    const rate = wrapper.get<HTMLInputElement>('input[type="range"]')
    const step = wrapper.findAll('button').find((item) => item.text() === 'Step →')!

    expect(rate.attributes('aria-valuetext')).toBe('0.25')
    expect(answer).not.toHaveBeenCalled()
    await rate.setValue('50')
    expect(answer).toHaveBeenCalledExactlyOnceWith({ position: 50 }, { complete: true })
    await step.trigger('click')
    expect(wrapper.get(plot).attributes('aria-label')).toContain('Step 1: w = 3, loss 1')
    expect(step.element.disabled).toBe(true)

    await wrapper.setProps({ result: { verdict: 'correct', score: 1 } })
    expect(rate.element.disabled).toBe(true)
    expect(wrapper.findAll('button').find((item) => item.text() === 'Start over')!.element.disabled).toBe(true)
    await wrapper.setProps({ result: null, config: { ...config, goal: 'diverge', start: 1, initialPosition: 2 } })
    expect(rate.element.disabled).toBe(false)
    expect(rate.attributes('aria-valuetext')).toBe('0.02')
    expect(wrapper.get(plot).attributes('aria-label')).toContain('Step 0: w = 1')
    expect(answer).toHaveBeenCalledTimes(1)
  })

  it('warns when large steps leave the chart and resets the plot on a rate change', async () => {
    const wrapper = mount(GradientDescent, { props: { config } })
    const toggle = wrapper.findAll('button').find((item) => item.text() === 'Predict each step')!
    await toggle.trigger('click')
    const rate = wrapper.get('input[type="range"]')
    await rate.setValue('125')
    const step = wrapper.findAll('button').find((item) => item.text() === 'Step →')!
    await step.trigger('click')
    await step.trigger('click')
    expect(wrapper.get('[role="status"]').text()).toContain('steps diverge')

    await rate.setValue('30')
    expect(wrapper.find('[role="status"]').exists()).toBe(false)
    expect(wrapper.get(plot).attributes('aria-label')).toContain('Step 0: w = 0')
  })
})
