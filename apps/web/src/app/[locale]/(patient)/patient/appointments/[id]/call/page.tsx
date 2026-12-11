import { notFound } from 'next/navigation';

import { CallView } from '@/components/teleconsult/Views';
import { resolveLocaleParam } from '@/i18n/params';

export default async function Page({
  params,
}: {
  params: Promise<{ locale: string; id: string }>;
}) {
  await resolveLocaleParam(params);
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  return <CallView base="/patient/appointments" appointmentId={id} />;
}
