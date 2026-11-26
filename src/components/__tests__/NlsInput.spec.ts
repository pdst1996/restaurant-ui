import { mount } from '@vue/test-utils'
import { describe, expect, it } from 'vitest'
import i18n, { setLocale } from '@/locales'
import NlsInput from '../NlsInput.vue'

describe('NlsInput', () => {
  it('switches translations and emits a fresh map, preserving other languages', async () => {
    setLocale('en')
    const value = { es: 'Ensalada' }
    const wrapper = mount(NlsInput, {
      global: { plugins: [i18n] }, props: { label: 'Product name', value, required: true },
    })
    expect(wrapper.get('input').element.value).toBe('Ensalada')
    expect(wrapper.get('option[value="en"]').text()).toContain('Not translated')
    await wrapper.get('select').setValue('en')
    expect(wrapper.get('input').attributes('lang')).toBe('en')
    await wrapper.get('input').setValue('Salad')
    expect(wrapper.emitted('change')).toEqual([[{ es: 'Ensalada', en: 'Salad' }]])
    expect(value).toEqual({ es: 'Ensalada' })
  })

  it('marks the missing store language and associates the textarea with its status', () => {
    setLocale('en')
    const wrapper = mount(NlsInput, {
      global: { plugins: [i18n] },
      props: { label: 'Description', mode: 'textarea', modelValue: { es: 'Texto' }, defaultLanguage: 'en', disabled: true },
    })
    const textarea = wrapper.get('textarea')
    expect(textarea.attributes('aria-invalid')).toBe('true')
    expect(textarea.attributes('aria-describedby')).toBe(wrapper.get('small').attributes('id'))
    expect(wrapper.get('small').text()).toContain('English')
    expect(wrapper.get('fieldset').attributes()).toHaveProperty('disabled')
  })
})
