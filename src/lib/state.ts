import { useEffect, useState, useSyncExternalStore } from 'react';
import type { AppState, Progress } from './types';

let state: AppState | null = null;
let progress: Record<string, Progress> = {};
const subs = new Set<() => void>();
const emit = () => subs.forEach((f) => f());
let started = false;

function start() {
  if (started) return;
  started = true;
  window.bm.getState().then((s) => {
    state = s;
    emit();
  });
  window.bm.onState((s) => {
    state = s;
    emit();
  });
  window.bm.onProgress((p) => {
    progress = p;
    emit();
  });
}

const subscribe = (f: () => void) => {
  start();
  subs.add(f);
  return () => subs.delete(f);
};

export const useAppState = () => useSyncExternalStore(subscribe, () => state);
export const useProgress = () => useSyncExternalStore(subscribe, () => progress);

export type ThemeName = 'light' | 'dark';

export function resolveTheme(pref: AppState['settings']['theme'] | undefined): ThemeName {
  if (pref === 'light' || pref === 'dark') return pref;
  return matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

export function useThemeSync(pref: AppState['settings']['theme'] | undefined) {
  const [resolved, setResolved] = useState<ThemeName>(() => resolveTheme(pref));
  useEffect(() => {
    const apply = () => {
      const t = resolveTheme(pref);
      document.documentElement.dataset.theme = t;
      setResolved(t);
    };
    apply();
    if (pref) localStorage.setItem('bm_theme', pref);
    const mq = matchMedia('(prefers-color-scheme: dark)');
    mq.addEventListener('change', apply);
    return () => mq.removeEventListener('change', apply);
  }, [pref]);
  return resolved;
}

/** Re-render every `ms` so relative times (t("5 минут назад")) stay fresh. */
export function useTick(ms = 30000) {
  const [, set] = useState(0);
  useEffect(() => {
    const t = setInterval(() => set((x) => x + 1), ms);
    return () => clearInterval(t);
  }, [ms]);
}
