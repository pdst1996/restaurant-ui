import { flushPromises, mount } from '@vue/test-utils'
import { describe, expect, it } from 'vitest'
import ElementPlus from 'element-plus'
import i18n, { setLocale } from '@/locales'
import NlsInput from '../NlsInput.vue'

describe('NlsInput', () => {
  it('switches translations and emits a fresh map, preserving other languages', async () => {
    setLocale('en')
    const value = { es: 'Ensalada' }
    const wrapper = mount(NlsInput, {
      attachTo: document.body,
      global: { plugins: [ElementPlus, i18n] }, props: { label: 'Product name', value, required: true },
    })
    const input = wrapper.get<HTMLInputElement>('input[lang]')
    expect(input.element.value).toBe('Ensalada')
    await wrapper.get('.el-select__wrapper').trigger('click')
    const english = Array.from(document.querySelectorAll<HTMLElement>('[role="option"]'))
      .find(option => option.textContent?.trim().startsWith('English'))
    expect(english?.textContent).toContain('Not translated')
    english!.click()
    await flushPromises()
    expect(input.attributes('lang')).toBe('en')
    await input.setValue('Salad')
    expect(wrapper.emitted('change')).toEqual([[{ es: 'Ensalada', en: 'Salad' }]])
    expect(value).toEqual({ es: 'Ensalada' })
    wrapper.unmount()
  })

  it('marks the missing store language and associates the textarea with its status', () => {
    setLocale('en')
    const wrapper = mount(NlsInput, {
      global: { plugins: [ElementPlus, i18n] },
      props: { label: 'Description', mode: 'textarea', modelValue: { es: 'Texto' }, defaultLanguage: 'en', disabled: true },
    })
    const textarea = wrapper.get('textarea')
    expect(textarea.attributes('aria-invalid')).toBe('true')
    expect(textarea.attributes('aria-describedby')).toBe(wrapper.get('small').attributes('id'))
    expect(wrapper.get('small').text()).toContain('English')
    expect(wrapper.get('fieldset').attributes()).toHaveProperty('disabled')
    wrapper.unmount()
  })
})
