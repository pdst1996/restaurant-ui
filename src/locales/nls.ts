export type Translations = Record<string, string>

export function localizedText(values: Translations | undefined, preferred: string, defaultLanguage: string, fallback = '') {
  return values?.[preferred]?.trim() || values?.[defaultLanguage]?.trim() ||
    Object.values(values ?? {}).find((value) => value.trim()) || fallback
}

export function cleanTranslations(values?: Translations): Translations {
  return Object.fromEntries(Object.entries(values ?? {}).flatMap(([key, value]) =>
    value.trim() ? [[key, value.trim()]] : [],
  ))
}
