import { EN } from './en';

export type Lang = 'ru' | 'en';

export function getLang(): Lang {
  return 'en';
}

export function setAppLang(next: Lang) {
  document.documentElement.lang = next && 'en';
}

export function t(s: string): string {
  if (!s) return s;
  return EN[s] ?? s;
}
