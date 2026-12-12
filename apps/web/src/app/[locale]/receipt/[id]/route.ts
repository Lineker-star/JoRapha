import { type NextRequest, NextResponse } from 'next/server';
import { createFormatter, createTranslator } from 'next-intl';
import { z } from 'zod';

import { messages } from '@jorapha/i18n';

import { buildPdf, type PdfLine } from '@/lib/billing/pdf';
import { TIME_ZONE } from '@/lib/scheduling/rules';
import { createSupabaseServerClient } from '@/lib/supabase/server';

const receiptSchema = z.object({
  number: z.string(),
  organization_name: z.string(),
  payer_name: z.string(),
  service_date: z.string(),
  service_xaf: z.number().int(),
  platform_fee_xaf: z.number().int(),
  provider_fee_xaf: z.number().int(),
  total_xaf: z.number().int(),
  paid_at: z.string(),
  status: z.enum(['paid', 'partially_refunded', 'refunded']),
  provider: z.string().nullable(),
  provider_ref_tail: z.string().nullable(),
  phone_hint: z.string().nullable(),
  refunds: z.array(z.object({ amount_xaf: z.number().int(), at: z.string() })),
});

/**
 * The receipt of a paid invoice as a PDF (Step 5.4). The database checks the reader (the patient side, or the
 * facility admin with two-step sign-in) and audits it. No clinical detail: facility, date, amounts and fees.
 */
export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ locale: string; id: string }> },
) {
  const { locale: raw, id } = await params;
  const locale = raw === 'en' ? 'en' : 'fr';
  if (!z.guid().safeParse(id).success) return new NextResponse(null, { status: 404 });
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.schema('api').rpc('payment_receipt', { p_invoice_id: id });
  const parsed = receiptSchema.safeParse(data);
  if (error || !parsed.success) return new NextResponse(null, { status: 404 });
  const r = parsed.data;
  const t = createTranslator({ locale, messages: messages[locale], namespace: 'billing' });
  const format = createFormatter({ locale, timeZone: TIME_ZONE });
  const xaf = (n: number) => t('amount', { amount: format.number(n) });
  const when = (iso: string) =>
    format.dateTime(new Date(iso), { dateStyle: 'long', timeStyle: 'short', timeZone: TIME_ZONE });
  const lines: PdfLine[] = [
    { text: 'JoRapha', size: 18, bold: true },
    { text: t('receipt.title', { number: r.number }), size: 14, bold: true, gap: 6 },
    { text: t('receipt.paidAt', { date: when(r.paid_at) }), gap: 10 },
    { text: t('receipt.payer', { name: r.payer_name }) },
    { text: t('receipt.facility', { name: r.organization_name }) },
    { text: t('receipt.serviceDate', { date: when(r.service_date) }) },
    { text: `${t('quote.service')} : ${xaf(r.service_xaf)}`, gap: 12 },
    { text: `${t('quote.platformFee')} : ${xaf(r.platform_fee_xaf)}` },
    { text: `${t('quote.providerFee')} : ${xaf(r.provider_fee_xaf)}` },
    { text: `${t('quote.total')} : ${xaf(r.total_xaf)}`, bold: true },
    {
      text: t('receipt.method', {
        provider: r.provider ?? '-',
        ref: r.provider_ref_tail ?? '-',
        phone: r.phone_hint ?? '---',
      }),
      gap: 10,
    },
    ...r.refunds.map((x) => ({
      text: t('receipt.refund', { amount: xaf(x.amount_xaf), date: when(x.at) }),
    })),
    ...(r.status === 'refunded' ? [{ text: t('status.refunded'), bold: true }] : []),
    { text: t('receipt.footer'), size: 9, gap: 24 },
  ];
  const pdf = buildPdf(lines, t('receipt.title', { number: r.number }));
  return new NextResponse(new Blob([pdf as BlobPart], { type: 'application/pdf' }), {
    headers: {
      'content-type': 'application/pdf',
      'content-disposition': `attachment; filename="${r.number}.pdf"`,
      'cache-control': 'private, no-store',
    },
  });
}
