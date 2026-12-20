import { describe, expect, it } from 'vitest';

import { contentSecurityPolicy, securityHeaders } from './headers';

const directive = (csp: string, name: string) =>
  csp
    .split('; ')
    .find((d) => d.startsWith(`${name} `))
    ?.split(' ')
    .slice(1) ?? [];

describe('security headers', () => {
  const csp = contentSecurityPolicy({ supabaseUrl: 'https://abc.supabase.co' });

  it('allows the Supabase project over https and wss, and nothing for a bad address', () => {
    expect(directive(csp, 'connect-src')).toEqual(
      expect.arrayContaining(['https://abc.supabase.co', 'wss://abc.supabase.co']),
    );
    const none = contentSecurityPolicy({ supabaseUrl: 'javascript:alert(1)' });
    expect(none).not.toContain('javascript');
    expect(contentSecurityPolicy({ supabaseUrl: 'not a url' })).not.toContain('not a url');
  });

  it('never allows eval in production, and keeps framing and plugins off', () => {
    expect(directive(csp, 'script-src')).not.toContain("'unsafe-eval'");
    expect(directive(contentSecurityPolicy({ dev: true }), 'script-src')).toContain(
      "'unsafe-eval'",
    );
    expect(directive(csp, 'frame-ancestors')).toEqual(["'none'"]);
    expect(directive(csp, 'object-src')).toEqual(["'none'"]);
  });

  it('sends the policy as report-only with no report address, plus the fixed headers', () => {
    const headers = Object.fromEntries(
      securityHeaders({ supabaseUrl: 'https://abc.supabase.co' }).map((h) => [h.key, h.value]),
    );
    expect(headers['Content-Security-Policy']).toBeUndefined();
    expect(headers['Content-Security-Policy-Report-Only']).not.toMatch(/report-(uri|to)/);
    expect(headers['X-Frame-Options']).toBe('DENY');
    expect(headers['X-Content-Type-Options']).toBe('nosniff');
    expect(headers['Permissions-Policy']).toContain('camera=(self)');
    expect(headers['Strict-Transport-Security']).toBe('max-age=63072000; includeSubDomains');
  });

  it('sends no HSTS in development (http://localhost)', () => {
    const keys = securityHeaders({ dev: true }).map((h) => h.key);
    expect(keys).not.toContain('Strict-Transport-Security');
  });
});
