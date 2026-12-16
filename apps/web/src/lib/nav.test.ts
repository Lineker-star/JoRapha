import { existsSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

import { ROLES } from './access';
import { areas } from './areas';
import {
  activeItem,
  areaOf,
  areasFor,
  fullScreen,
  inApp,
  navFor,
  tabsOf,
  VISITOR_NAV,
} from './nav';

const GROUP = {
  patient: '(patient)/',
  clinician: '(clinician)/',
  facility: '(facility)/',
  admin: '(admin)/',
} as const;
const page = (href: string) => {
  const area = areas.find((a) => href === `/${a.id}` || href.startsWith(`/${a.id}/`));
  return new URL(
    `../app/[locale]/${area ? GROUP[area.id] : ''}${href.slice(1)}/page.tsx`,
    import.meta.url,
  );
};

describe('menus', () => {
  it('lead only to pages that exist, each once', () => {
    for (const { id } of areas) {
      const items = navFor(id, ROLES);
      expect(new Set(items.map((i) => i.href)).size).toBe(items.length);
      for (const i of items) expect(existsSync(page(i.href)), i.href).toBe(true);
    }
  });

  it('always fit a phone: four tabs at most, then the menu', () => {
    for (const { id } of areas) {
      expect(tabsOf(navFor(id, ROLES)).length).toBeLessThanOrEqual(4);
      expect(tabsOf(navFor(id, ROLES))[0]?.key).toBe('home');
    }
  });

  it('show a role only its own tools', () => {
    const lab = navFor('facility', ['lab_staff']).map((i) => i.key);
    expect(lab).toContain('lab');
    expect(lab).not.toContain('pharmacy');
    expect(lab).not.toContain('staff');
    const reviewer = navFor('admin', ['records_reviewer']).map((i) => i.key);
    expect(reviewer).not.toContain('test');
    expect(reviewer).not.toContain('billing');
  });

  it('offer only the areas of the person', () => {
    expect(areasFor(['patient'])).toEqual(['patient']);
    expect(areasFor(['clinician'])).toContain('clinician');
    expect(areasFor(['clinician'])).not.toContain('admin');
    expect(areaOf('/account', ['patient'])).toBe('patient');
    expect(areaOf('/account', ['clinician'])).toBe('clinician');
    expect(areaOf('/patient/health', ['clinician'])).toBe('patient');
  });

  it('mark the entry of the open page, the closest one', () => {
    const items = navFor('patient', ['patient']);
    expect(activeItem('/patient', items)?.key).toBe('home');
    expect(activeItem('/patient/appointments/x/messages', items)?.key).toBe('appointments');
    expect(activeItem('/account/inbox', items)?.key).toBe('notifications');
    expect(activeItem('/patient/records/x', items)).toBeUndefined();
  });

  it('give visitors pages that exist, four tabs and the menu', () => {
    for (const i of VISITOR_NAV) expect(existsSync(page(i.href)), i.href).toBe(true);
    expect(tabsOf(VISITOR_NAV).map((i) => i.key)).toEqual(['home', 'findCare', 'book', 'signIn']);
    expect(activeItem('/', VISITOR_NAV)?.key).toBe('home');
    expect(activeItem('/directory', VISITOR_NAV)?.key).toBe('findCare');
  });

  it('keep the app frame everywhere but on printed pages', () => {
    for (const p of ['/prescriptions/x', '/receipt/x', '/lab-label/x'])
      expect(inApp(p), p).toBe(false);
    for (const p of ['/', '/sign-in', '/help', '/patient/health']) expect(inApp(p), p).toBe(true);
    expect(fullScreen('/patient/appointments/x/call')).toBe(true);
    expect(fullScreen('/patient/appointments')).toBe(false);
  });
});
