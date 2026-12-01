import content from '../content/emergency-notice.json';

type NoticeTexts = Record<'fr' | 'en', string>;

/** Not compared with today: a phone's wrong clock must never hide an approved notice. */
function isRealDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const time = Date.parse(`${value}T00:00:00Z`);
  return !Number.isNaN(time) && new Date(time).toISOString().startsWith(value);
}

/** Both texts, but only when the approval is complete: never a draft, and never one language without the other. */
export function approvedNotice(value: unknown): NoticeTexts | null {
  if (value === null || typeof value !== 'object') return null;
  const notice = value as Record<string, unknown>;
  const text = (field: string) => {
    const found = notice[field];
    return typeof found === 'string' && found.trim() !== '' ? found : null;
  };
  const approvedOn = text('approvedOn');
  const fr = text('fr');
  const en = text('en');
  if (!text('version') || !text('approvedBy') || !approvedOn || !fr || !en) return null;
  return isRealDate(approvedOn) ? { fr, en } : null;
}

/** The approved emergency notice, or null. Part of the app, so it also works offline. See content/README.md. */
export function emergencyNotice(locale: 'fr' | 'en'): string | null {
  return approvedNotice(content)?.[locale] ?? null;
}
