'use client';

import { useTranslations } from 'next-intl';

import { buttonClass } from '@/components/ui/Button';
import { Icon } from '@/components/ui/Icon';
import { calendarFile } from '@/lib/scheduling/calendar';

/** Saves a confirmed appointment as a calendar file, made in the browser: nothing is sent anywhere. */
export function AddToCalendar({
  appointmentId,
  startsAt,
  endsAt,
  when,
}: {
  appointmentId: string;
  startsAt: string;
  endsAt: string;
  /** The visit's date and time as shown on its card: tells the buttons apart for screen readers. */
  when: string;
}) {
  const t = useTranslations('scheduling.appointments.calendar');
  const save = () => {
    const file = calendarFile(
      { appointmentId, startsAt, endsAt, title: t('title'), note: t('note') },
      new Date(),
    );
    const url = URL.createObjectURL(new Blob([file], { type: 'text/calendar;charset=utf-8' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = 'jorapha.ics';
    a.click();
    // Later, not at once: some phone browsers read the file only after the click has returned.
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
  };
  return (
    <div className="w-full sm:w-auto">
      <button
        type="button"
        onClick={save}
        aria-label={t('addFor', { when })}
        className={buttonClass('secondary')}
      >
        <Icon name="calendar" />
        {t('add')}
      </button>
      <p className="mt-1 max-w-sm text-xs text-ink-600">{t('hint')}</p>
    </div>
  );
}
