import { t } from '../lib/i18n';
import { Button } from '../components/ui';
import { IDisk, IPlus, IServer } from '../components/icons';

const STEPS = [
  [t("Выберите источник"), t("Сервер по SFTP, FTP, FTPS или WebDAV — или папка и диск на этом компьютере.")],
  [t("Выберите папки"), t("Что копировать и куда класть копию.")],
  [t("Задайте расписание"), t("Каждую ночь, по будням или каждый час. Пропущенный запуск догонится сам.")],
];

export function Empty({ onCreate }: { onCreate: () => void }) {
  return (
    <div className="flex h-full items-center justify-center overflow-y-auto px-10 py-10">
      <div className="grid w-full max-w-[980px] grid-cols-[minmax(0,1fr)_minmax(0,0.9fr)] items-center gap-14">
        <div>
          <div className="eyebrow">Backup Master</div>
          <h1 className="mt-3 text-[34px] font-semibold leading-[1.08] tracking-[-0.035em]">
            {t("Бэкап любого сервера")}
            <br />
            {t("или хостинга ")}<span className="text-accent">{t("на вашем ПК")}</span>
          </h1>
          <p className="mt-4 max-w-[44ch] text-[14px] leading-relaxed text-ink-2">
            {t("Программа сама забирает файлы с хостинга по расписанию, докачивает при обрывах и хранит прежние версии. Первый раз — всё целиком, дальше только изменения.")}
          </p>
          <Button variant="primary" size="lg" className="mt-7" icon={<IPlus size={14} />} onClick={onCreate}>
            {t("Создать первую копию")}
          </Button>
          <ol className="mt-10 space-y-4">
            {STEPS.map(([t, d], i) => (
              <li key={t} className="grid grid-cols-[34px_minmax(0,1fr)] gap-3">
                <span className="mono pt-px text-[12px] text-accent">0{i + 1}</span>
                <span>
                  <span className="block text-[13.5px] font-medium text-ink">{t}</span>
                  <span className="block text-[12.5px] leading-snug text-ink-3">{d}</span>
                </span>
              </li>
            ))}
          </ol>
        </div>

        <div className="relative aspect-[4/5] overflow-hidden rounded-[28px] border border-line bg-surface" aria-hidden>
          <svg className="absolute inset-0 h-full w-full text-line" xmlns="http://www.w3.org/2000/svg">
            <defs>
              <pattern id="grid" width="22" height="22" patternUnits="userSpaceOnUse">
                <path d="M22 0H0V22" fill="none" stroke="currentColor" strokeWidth="0.6" />
              </pattern>
            </defs>
            <rect width="100%" height="100%" fill="url(#grid)" />
          </svg>
          <div className="absolute inset-x-10 top-12 rounded-2xl border border-line bg-bg p-4 shadow-pop">
            <div className="flex items-center gap-2.5">
              <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-sunken text-ink-2">
                <IServer size={16} />
              </span>
              <div>
                <div className="eyebrow">{t("Сервер")}</div>
                <div className="mono text-[12px] text-ink">root@203.0.113.10</div>
              </div>
            </div>
            <div className="mono mt-3 space-y-1 text-[11px] text-ink-3">
              <div>/var/www/site</div>
              <div>/backup/admin.2026-10-11.tar</div>
            </div>
          </div>
          <svg className="absolute left-1/2 top-[38%] h-[24%] w-6 -translate-x-1/2" viewBox="0 0 24 100" preserveAspectRatio="none">
            <line x1="12" y1="0" x2="12" y2="92" stroke="var(--accent)" strokeWidth="2" strokeDasharray="6 6" className="flow" vectorEffect="non-scaling-stroke" />
            <path d="M6 88 12 98 18 88" fill="none" stroke="var(--accent)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
          </svg>
          <div className="absolute inset-x-10 bottom-12 rounded-2xl border border-line bg-bg p-4 shadow-pop">
            <div className="flex items-center gap-2.5">
              <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-accent text-accent-ink">
                <IDisk size={16} />
              </span>
              <div>
                <div className="eyebrow">{t("Компьютер")}</div>
                <div className="mono text-[12px] text-ink">D:\BACKUP\SITE</div>
              </div>
            </div>
            <div className="mt-3 flex h-6 items-end gap-[3px]">
              {[3, 5, 4, 8, 3, 2, 6, 12, 4, 3, 5, 7, 4, 3, 9, 4, 5, 3, 4, 14].map((h, i) => (
                <span key={i} className={i === 7 ? 'w-full rounded-[1.5px] bg-warn' : 'w-full rounded-[1.5px] bg-ok'} style={{ height: `${h * 7}%` }} />
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
