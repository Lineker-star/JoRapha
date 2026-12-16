import { useTranslation } from 'react-i18next';
import { Text } from 'react-native';

import type { Visits } from '../lib/appointments';
import { inCameroon } from './AppointmentCard';
import { Message } from './ui';

/** How fresh the visits are, and what is missing from them. */
export function VisitsStatus({ visits, at }: { visits: Visits; at: number | null }) {
  const { t, i18n } = useTranslation();
  return (
    <>
      {visits.movesFailed ? <Message tone="error">{t('mobile.app.movesFailed')}</Message> : null}
      {visits.someHidden ? <Message tone="info">{t('mobile.app.someHidden')}</Message> : null}
      {at !== null ? (
        <Text className="text-xs text-ink-600">
          {t('mobile.app.updated', {
            time: inCameroon(new Date(at).toISOString(), i18n.language, {
              dateStyle: 'medium',
              timeStyle: 'short',
            }),
          })}
        </Text>
      ) : null}
    </>
  );
}
