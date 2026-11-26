import { createI18n } from 'vue-i18n'
import en from './en.json'
import es from './es.json'
import { isLanguage, type Language } from '@/common/Constants'

const LOCALE_KEY = 'app_locale'

export function browserLanguage(): Language {
  const savedLocale = localStorage.getItem(LOCALE_KEY)
  const detected = navigator.language.split('-')[0]
  return isLanguage(savedLocale) ? savedLocale : isLanguage(detected) ? detected : 'es'
}

const i18n = createI18n({
  legacy: false, // habilita la Composition API (useI18n)
  locale: browserLanguage(),
  fallbackLocale: 'es',
  messages: { en, es },
})

export function setLocale(locale: Language, rememberInBrowser = true) {
  i18n.global.locale.value = locale
  if (rememberInBrowser) localStorage.setItem(LOCALE_KEY, locale)
}

export function getLocale(): string {
  return i18n.global.locale.value
}


export default i18n
