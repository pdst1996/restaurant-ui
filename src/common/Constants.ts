export const MAX_TIMEOUT = 10_000;
export const BASE_URL = import.meta.env.VITE_API_BASE_URL || 'http://localhost:8088/api';
export const LOCALES = [
  {
    "key": "en",
    "label": "English"
  },
  {
    "key": "es",
    "label": "Español"
  }
] as const;
export type Language = typeof LOCALES[number]['key']
export function isLanguage(value: unknown): value is Language {
  return LOCALES.some((language) => language.key === value)
}
export const VAR_LOADING = "isAppLoading";
export const VAR_LOADING_FC = "isAppLoadingFC";
export const FALLBACK_IMG = '/images/item_not_found.png';
