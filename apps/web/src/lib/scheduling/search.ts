import { CHANNELS, type Channel, TIME_ZONE } from './rules';

/** Parts of the day, in Cameroon time: morning before noon, afternoon before 17:00, evening after. */
export const DAY_PARTS = ['morning', 'afternoon', 'evening'] as const;
export type DayPart = (typeof DAY_PARTS)[number];
export const SPANS = [7, 14, 28] as const;
export type Span = (typeof SPANS)[number];
export const SORTS = ['soonest', 'price'] as const;
export type Sort = (typeof SORTS)[number];

/** What a patient asks for on the booking page. Anything unreadable is left out rather than guessed. */
export interface BookingSearch {
  q: string | null;
  org: string | null;
  channel: Channel | null;
  from: string | null;
  days: Span;
  part: DayPart | null;
  maxPrice: number | null;
  sort: Sort;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const one = (v: string | string[] | undefined) => (typeof v === 'string' ? v.trim() : '');
const has = <T extends string>(list: readonly T[], v: string): v is T =>
  (list as readonly string[]).includes(v);

/** Days from today (Cameroon) that a search may start on: today up to 27 days ahead (find_slots covers 28). */
export function readSearch(
  params: Record<string, string | string[] | undefined>,
  today: string,
): BookingSearch {
  const q = one(params.q).slice(0, 80);
  const channel = one(params.channel);
  const from = one(params.from);
  const days = Number(one(params.days));
  const part = one(params.part);
  const max = one(params.max);
  const sort = one(params.sort);
  const latest = addDays(today, 27);
  return {
    q: q.length >= 2 ? q : null,
    org: UUID.test(one(params.org)) ? one(params.org) : null,
    channel: has(CHANNELS, channel) ? channel : null,
    from: DAY.test(from) && from > today && from <= latest ? from : null,
    days: (SPANS as readonly number[]).includes(days) ? (days as Span) : 14,
    part: has(DAY_PARTS, part) ? part : null,
    maxPrice: /^\d{1,7}$/.test(max) ? Number(max) : null,
    sort: has(SORTS, sort) ? sort : 'soonest',
  };
}

/** A calendar day plus some days, both YYYY-MM-DD. */
export function addDays(day: string, n: number): string {
  const d = new Date(`${day}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** Lower case, without accents, so "Bétaré" matches "betare". */
export function fold(text: string): string {
  return text.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
}

export function dayPartOf(startsAt: string): DayPart {
  const hour = Number(
    new Intl.DateTimeFormat('en-GB', {
      hour: '2-digit',
      hourCycle: 'h23',
      timeZone: TIME_ZONE,
    }).format(new Date(startsAt)),
  );
  return hour < 12 ? 'morning' : hour < 17 ? 'afternoon' : 'evening';
}

interface Searchable {
  starts_at: string;
  channel: Channel;
  practitioner_name: string | null;
  organization_id: string;
  organization_name: string;
  location_name: string | null;
  price_xaf: number | null;
}

/**
 * The slots that match a search, in the order asked for. A slot without a known price never passes a price limit:
 * an unknown price is not a low one (RULE-08). Remote consultations are free.
 */
export function filterSlots<T extends Searchable>(slots: T[], s: BookingSearch): T[] {
  const words = s.q ? fold(s.q).split(/\s+/).filter(Boolean) : [];
  const found = slots.filter((slot) => {
    if (s.org && slot.organization_id !== s.org) return false;
    if (s.channel && slot.channel !== s.channel) return false;
    if (s.part && dayPartOf(slot.starts_at) !== s.part) return false;
    if (s.maxPrice !== null && (slot.price_xaf === null || slot.price_xaf > s.maxPrice))
      return false;
    if (words.length) {
      const text = fold(
        [slot.practitioner_name, slot.organization_name, slot.location_name]
          .filter(Boolean)
          .join(' '),
      );
      if (!words.every((w) => text.includes(w))) return false;
    }
    return true;
  });
  if (s.sort === 'price')
    return [...found].sort(
      (a, b) =>
        (a.price_xaf ?? Number.MAX_SAFE_INTEGER) - (b.price_xaf ?? Number.MAX_SAFE_INTEGER) ||
        a.starts_at.localeCompare(b.starts_at),
    );
  return found;
}

/** How many filters are set, for the "Filters (n)" button. */
export function activeFilters(s: BookingSearch): number {
  return [
    s.org,
    s.channel,
    s.from,
    s.part,
    s.maxPrice,
    s.days !== 14 ? s.days : null,
    s.sort !== 'soonest' ? s.sort : null,
  ].filter((v) => v !== null).length;
}

/** The address of the booking page for a search. */
export function searchHref(s: BookingSearch): string {
  const q = new URLSearchParams();
  if (s.q) q.set('q', s.q);
  if (s.org) q.set('org', s.org);
  if (s.channel) q.set('channel', s.channel);
  if (s.from) q.set('from', s.from);
  if (s.days !== 14) q.set('days', String(s.days));
  if (s.part) q.set('part', s.part);
  if (s.maxPrice !== null) q.set('max', String(s.maxPrice));
  if (s.sort !== 'soonest') q.set('sort', s.sort);
  const text = q.toString();
  return text ? `/patient/book?${text}` : '/patient/book';
}
