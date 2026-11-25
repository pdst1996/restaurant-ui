import { describe, expect, it } from 'vitest'
import { mount } from '@vue/test-utils'
import Check from '../Check.vue'

describe('Check', () => {
  it('muestra una palomita accesible con extremos y uniones redondeados', () => {
    const wrapper = mount(Check)

    expect(wrapper.attributes('role')).toBe('img')
    expect(wrapper.attributes('aria-label')).toBe('Completado')
    expect(wrapper.attributes('width')).toBe('64')
    expect(wrapper.attributes('height')).toBe('64')
    expect(wrapper.attributes('fill')).toBe('none')
    expect(wrapper.get('path').attributes('stroke-linecap')).toBe('round')
    expect(wrapper.get('path').attributes('stroke-linejoin')).toBe('round')
    expect(wrapper.get('path').attributes('pathLength')).toBe('100')
    expect(wrapper.find('rect').exists()).toBe(false)
  })

  it('permite personalizar el tamaño y la etiqueta', () => {
    const wrapper = mount(Check, {
      props: { size: 96, label: 'Orden guardada' },
    })

    expect(wrapper.attributes('width')).toBe('96')
    expect(wrapper.attributes('height')).toBe('96')
    expect(wrapper.attributes('aria-label')).toBe('Orden guardada')
  })

  it('acepta unidades CSS para el tamaño', () => {
    const wrapper = mount(Check, { props: { size: '2rem' } })

    expect(wrapper.attributes('width')).toBe('2rem')
    expect(wrapper.attributes('height')).toBe('2rem')
  })
})
