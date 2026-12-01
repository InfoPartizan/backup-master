import { t } from '../lib/i18n';
import { useEffect, useState } from 'react';
import { Button } from './ui';

interface Offer {
  version: string;
  notes: string;
  size: number;
}
interface Prog {
  phase: 'downloading' | 'launching';
  percent: number;
  received: number;
  total: number;
}

const dismissed = () => localStorage.getItem('bm-update-dismissed') || '';

/** Notification card. After it is closed, the title bar keeps an «Обновить» button. */
export function UpdateBar() {
  const [offer, setOffer] = useState<Offer | null>(null);
  const [hidden, setHidden] = useState(dismissed);
  const [prog, setProg] = useState<Prog | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    window.bm.updateGet().then((u) => u && setOffer(u));
    const off = window.bm.onUpdate((u) => {
      setOffer(u);
      setHidden(dismissed());
    });
    const offOpen = window.bm.onUpdateOpen(() => setHidden(''));
    const offP = window.bm.onUpdateProgress(setProg);
    const open = () => setHidden('');
    window.addEventListener('bm-update-open', open);
    return () => {
      off();
      offOpen();
      offP();
      window.removeEventListener('bm-update-open', open);
    };
  }, []);

  if (!offer || (hidden === offer.version && !prog)) return null;

  const install = async () => {
    setError('');
    setHidden('');
    const r = await window.bm.updateInstall();
    if (!r.ok) setError(r.error || t("Не удалось скачать обновление"));
  };

  const later = () => {
    localStorage.setItem('bm-update-dismissed', offer.version);
    setHidden(offer.version);
    setProg(null);
    window.dispatchEvent(new Event('bm-update-dismiss'));
  };

  return (
    <div className="fixed inset-0 z-40 flex items-center justify-center bg-black/35 p-6">
      <div className="w-full max-w-[420px] rounded-2xl border border-line bg-surface p-5 shadow-pop">
        <div className="text-[15px] font-semibold tracking-[-0.02em]">{t("Доступно обновление")}</div>
        <p className="mt-2 text-[13px] leading-relaxed text-ink-2">
          {prog?.phase === 'launching'
            ? t("Установщик скачан. Открываю его — дальше установка идёт как обычно.")
            : prog
              ? `Скачиваю версию ${offer.version}`
              : `Вышла версия ${offer.version}${offer.notes ? `. ${offer.notes}` : ''}. Скачается установщик, и его можно будет поставить поверх текущей программы.`}
        </p>
        {prog && (
          <div className="mt-4 h-2 overflow-hidden rounded-full bg-sunken">
            {prog.total > 0 && prog.phase !== 'launching' ? (
              <div className="h-full rounded-full bg-accent transition-[width] duration-300 ease-out" style={{ width: `${Math.min(100, Math.max(prog.percent, 2))}%` }} />
            ) : prog.phase === 'launching' ? (
              <div className="h-full w-full rounded-full bg-accent" />
            ) : (
              <div className="indeterminate h-full w-1/3 rounded-full bg-accent" />
            )}
          </div>
        )}
        {error && <div className="mt-2 text-[12.5px] text-err">{error}</div>}
        {!prog && (
          <div className="mt-4 flex items-center justify-end gap-2">
            <button type="button" className="px-2 text-[13px] text-ink-3 hover:text-ink" onClick={later}>
              Позже
            </button>
            <Button size="sm" variant="primary" onClick={install}>
              Обновить
            </Button>
          </div>
        )}
      </div>
    </div>
  );
}
