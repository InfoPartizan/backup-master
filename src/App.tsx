import { getLang, setAppLang, t, type Lang } from './lib/i18n';
import { useCallback, useEffect, useState } from 'react';
import { useAppState, useProgress, useThemeSync } from './lib/state';
import { TitleBar } from './components/TitleBar';
import { Sidebar } from './components/Sidebar';
import { JobWizard } from './components/JobWizard';
import { JobView, type Tab } from './views/JobView';
import { Empty } from './views/Empty';
import { Stats } from './views/Stats';
import { AppSettings, type SettingsTab } from './views/AppSettings';
import { Spinner } from './components/ui';
import { UpdateBar } from './components/UpdateBar';

function VersionCorner({ version }: { version: string }) {
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const check = async () => {
    setBusy(true);
    setNote('');
    const found = await window.bm.updateCheck();
    if (!found || !('version' in found)) {
      setNote(t("последняя"));
      setBusy(false);
      return;
    }
    localStorage.removeItem('bm-update-dismissed');
    window.dispatchEvent(new Event('bm-update-open'));
    const r = await window.bm.updateInstall();
    setBusy(false);
    if (!r.ok) setNote(r.error || t("не скачалось"));
  };
  return (
    <button type="button" onClick={check} title={t("Проверить обновление")} className="mono no-drag absolute bottom-2 right-3 z-30 text-[11px] text-ink-3 hover:text-ink">
      {busy ? t("проверка…") : note ? `${version} · ${note}` : version}
    </button>
  );
}

function resolveLang(pref: string | undefined): Lang {
  if (pref === 'ru' || pref === 'en') return pref;
  return (navigator.language || '').toLowerCase().startsWith('ru') ? 'ru' : 'en';
}

export default function App() {
  const state = useAppState();
  const progress = useProgress();
  const theme = useThemeSync(state?.settings.theme);
  setAppLang(state ? resolveLang(state.settings.lang) : getLang());
  const [selected, setSelected] = useState<string | null>(() => localStorage.getItem('bm_selected'));
  const [tab, setTab] = useState<Tab>('overview');
  const [wizard, setWizard] = useState(false);
  const [settings, setSettings] = useState<SettingsTab | null>(null);
  const [view, setView] = useState<'job' | 'stats'>('job');

  const select = useCallback((id: string) => {
    setSelected(id);
    setTab('overview');
    setView('job');
    localStorage.setItem('bm_selected', id);
  }, []);

  useEffect(() => window.bm.onFocusJob(select), [select]);

  useEffect(() => {
    if (!state) return;
    const pref = state.settings.lang;
    try {
      if (pref === 'ru' || pref === 'en') localStorage.setItem('bm_lang_pref', pref);
      else localStorage.removeItem('bm_lang_pref');
    } catch { /* private mode */ }
  }, [state]);

  useEffect(() => {
    if (!state) return;
    if (!state.jobs.length) {
      if (selected) setSelected(null);
      return;
    }
    if (!selected || !state.jobs.some((j) => j.id === selected)) select(state.jobs[0].id);
  }, [state, selected, select]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const mod = e.metaKey || e.ctrlKey;
      if (mod && (e.code === 'KeyK' || e.key.toLowerCase() === 'k')) {
        e.preventDefault();
        document.getElementById('job-search')?.focus();
      } else if (mod && (e.code === 'KeyN' || e.key.toLowerCase() === 'n')) {
        e.preventDefault();
        setWizard(true);
      } else if (mod && (e.code === 'Comma' || e.key === ',')) {
        e.preventDefault();
        setSettings('general');
      } else if (mod && (e.code === 'Enter' || e.key === 'Enter') && selected) {
        e.preventDefault();
        window.bm.runJob(selected);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [selected]);

  const job = state?.jobs.find((j) => j.id === selected);

  return (
    <div className="relative flex h-full flex-col">
      <TitleBar state={state} progress={progress} theme={theme} onOpenSettings={() => setSettings('general')} onSelectJob={select} statsOpen={view === 'stats' && !!state?.jobs.length} onToggleStats={() => setView((v) => (v === 'stats' ? 'job' : 'stats'))} />
      <UpdateBar />
      {!state ? (
        <div className="flex flex-1 items-center justify-center text-ink-3">
          <Spinner />
        </div>
      ) : (
        <>
          <div className="flex min-h-0 flex-1">
            {state.jobs.length > 0 && <Sidebar state={state} progress={progress} selected={view === 'stats' ? null : selected} onSelect={select} onCreate={() => setWizard(true)} onConnections={() => setSettings('connections')} />}
            <main className="min-w-0 flex-1">
              {view === 'stats' && state.jobs.length > 0 ? (
                <Stats state={state} onSelectJob={select} />
              ) : job ? (
                <JobView key={job.id} state={state} job={job} progress={progress[job.id]} tab={tab} onTab={setTab} onDeleted={() => setSelected(null)} />
              ) : (
                <Empty onCreate={() => setWizard(true)} />
              )}
            </main>
          </div>
        </>
      )}
      {state && wizard && (
        <JobWizard
          state={state}
          onClose={() => setWizard(false)}
          onCreated={(j) => {
            setWizard(false);
            select(j.id);
          }}
        />
      )}
      {state && settings && <AppSettings state={state} tab={settings} onTab={setSettings} onClose={() => setSettings(null)} />}
      {state && <VersionCorner version={state.version} />}
    </div>
  );
}
