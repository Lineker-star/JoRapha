import { SPECIALTIES } from '../credentialing/rules';
import { CHANNELS, type Channel, TIME_ZONE } from './rules';

export type Specialty = (typeof SPECIALTIES)[number];

/** Parts of the day, in Cameroon time: morning before noon, afternoon before 17:00, evening after. */
export const DAY_PARTS = ['morning', 'afternoon', 'evening'] as const;
export type DayPart = (typeof DAY_PARTS)[number];
export const SPANS = [7, 14, 28] as const;
export type Span = (typeof SPANS)[number];
export const SORTS = ['soonest', 'price'] as const;
export type Sort = (typeof SORTS)[number];

/**
 * The filters a patient sets on the booking page, kept in the page address. Anything unreadable is left out rather
 * than guessed. The typed name search is not here: patients may type health words into it, so it stays in the
 * browser and never reaches the address, the server or request logs (see matchesName).
 */
export interface BookingSearch {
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
  const channel = one(params.channel);
  const from = one(params.from);
  const days = Number(one(params.days));
  const part = one(params.part);
  const max = one(params.max);
  const sort = one(params.sort);
  const latest = addDays(today, 27);
  return {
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
  const found = slots.filter((slot) => {
    if (s.org && slot.organization_id !== s.org) return false;
    if (s.channel && slot.channel !== s.channel) return false;
    if (s.part && dayPartOf(slot.starts_at) !== s.part) return false;
    if (s.maxPrice !== null && (slot.price_xaf === null || slot.price_xaf > s.maxPrice))
      return false;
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

type Named = Pick<Searchable, 'practitioner_name' | 'organization_name' | 'location_name'>;

/**
 * Whether a slot's clinician, facility or place matches every word typed, ignoring case and accents. Runs in the
 * browser only. Fewer than 2 characters match everything.
 */
export function matchesName(slot: Named, query: string): boolean {
  const words = fold(query.trim().slice(0, 80)).split(/\s+/).filter(Boolean);
  if (words.join('').length < 2) return true;
  const text = fold(
    [slot.practitioner_name, slot.organization_name, slot.location_name].filter(Boolean).join(' '),
  );
  return words.every((w) => text.includes(w));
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

/**
 * The specialties found among the loaded free times, in the order of the approved list (credentialing). Codes the
 * web does not know are left out rather than shown raw, and so is "other", which tells a patient nothing. Like the name search, the chosen specialty stays in the
 * browser: it can hint at the patient's health (for example obstetrics), so it never goes into the page address.
 */
export function specialtiesOf(slots: { specialty_code: string | null }[]): Specialty[] {
  const found = new Set(slots.map((s) => s.specialty_code));
  return SPECIALTIES.filter((code) => code !== 'other' && found.has(code));
}

/** Whether a free time matches the chosen specialty; no choice matches everything. */
export function matchesSpecialty(
  slot: { specialty_code: string | null },
  specialty: Specialty | null,
): boolean {
  return specialty === null || slot.specialty_code === specialty;
}

/** Up to two initials, without a title: "Dr Test Mballa" gives TM. Empty when there is no name. */
export function initials(name: string | null): string {
  const words = (name ?? '')
    .split(/[\s-]+/)
    .filter((w) => /^\p{L}/u.test(w) && !/^(dr|pr|prof|mme|mr|m|mlle|mrs|ms)\.?$/i.test(w));
  const [first, last] = [words[0], words.length > 1 ? words[words.length - 1] : undefined];
  return [first, last].map((w) => (w ? [...w][0]!.toUpperCase() : '')).join('');
}

/** One clinician among the free times, for the "by clinician" view. */
export interface ClinicianCard {
  id: string;
  name: string | null;
  /** Declared specialties found on their times (never verified; see 0050). */
  specialties: Specialty[];
  facilities: string[];
  channels: Channel[];
  /** Start of their soonest free time. */
  next: string;
  /** Their first free times, to choose directly. */
  soon: { slot_id: string; starts_at: string; channel: Channel; organization_name: string }[];
  count: number;
}

type ByClinician = {
  slot_id: string;
  practitioner_id: string;
  practitioner_name: string | null;
  organization_name: string;
  channel: Channel;
  starts_at: string;
  specialty_code: string | null;
};

/**
 * The clinicians who have free times among these, soonest first. Only what the times already say: no price here,
 * as a price is shown only with its source and date (RULE-08), on the time itself.
 */
export function cliniciansOf(slots: ByClinician[]): ClinicianCard[] {
  const by = new Map<string, ByClinician[]>();
  for (const s of slots) by.set(s.practitioner_id, [...(by.get(s.practitioner_id) ?? []), s]);
  return [...by.entries()]
    .map(([id, own]) => ({
      id,
      name: own.find((s) => s.practitioner_name)?.practitioner_name ?? null,
      specialties: specialtiesOf(own),
      facilities: [...new Set(own.map((s) => s.organization_name))].sort((a, b) =>
        a.localeCompare(b),
      ),
      channels: CHANNELS.filter((c) => own.some((s) => s.channel === c)),
      next: own.map((s) => s.starts_at).reduce((a, b) => (b < a ? b : a)),
      soon: [...own]
        .sort((a, b) => a.starts_at.localeCompare(b.starts_at))
        .slice(0, 3)
        .map(({ slot_id, starts_at, channel, organization_name }) => ({
          slot_id,
          starts_at,
          channel,
          organization_name,
        })),
      count: own.length,
    }))
    .sort((a, b) => a.next.localeCompare(b.next) || a.id.localeCompare(b.id));
}
