import { withActor } from '../src/db.js';
import { randomUUID } from 'node:crypto';
// Ticket #7 acceptance gaps found by the test step: web-mode parity with the
// native checks (generic errors, rate limit, inactive profile) and the web
// cookie's 30-minute lifetime as seen by the browser.
import { describe, expect, it, vi } from 'vitest';
import { authFixture, sessionCookie, totp } from './auth-fixture.js';
import { WEB_COOKIE } from '../src/auth.js';

const passwordWork = vi.hoisted(() => ({ hash: vi.fn(), verify: vi.fn() }));
// Observe the real library password work; hashing and verification still run.
vi.mock('better-auth', async (importOriginal) => {
  const original = await importOriginal<typeof import('better-auth')>();
  return {
    ...original,
    betterAuth: (...args: Parameters<typeof original.betterAuth>) => {
      const auth = original.betterAuth(...args);
      void auth.$context.then((context) => {
        const { hash, verify } = context.password;
        context.password.hash = (...input) => {
          passwordWork.hash();
          return hash(...input);
        };
        context.password.verify = (...input) => {
          passwordWork.verify();
          return verify(...input);
        };
      });
      return auth;
    },
  };
});

const maxAge = (setCookie: string | string[] | undefined) => {
  const value = (Array.isArray(setCookie) ? setCookie : [setCookie ?? ''])
    .filter((v) => v.startsWith(`${WEB_COOKIE}=`))
    .at(-1);
  expect(value).toBeDefined();
  expect(value).toMatch(/; Path=\/; HttpOnly; Secure; SameSite=Strict;/);
  return Number(/Max-Age=(\d+)/.exec(value!)![1]);
};

describe('US-010/015 web-mode acceptance (test step)', () => {
  it.each(['native', 'web'] as const)(
    'keeps repeated wrong, unknown and inactive credentials indistinguishable on %s sign-in',
    async (mode) => {
      const f = await authFixture();
      try {
        const inactiveEmail = `${randomUUID()}@example.com`;
        const inactive = await f.admin.create({
          email: inactiveEmail,
          password: f.password,
          actorId: f.actorId,
          displayName: 'Synthetic inactive staff',
        });
        await withActor(f.owner, f.actorId, (trx) =>
          trx
            .updateTable('staff_profiles')
            .set({ active: false })
            .where('id', '=', inactive.staffId)
            .execute(),
        );
        const inactiveUser = await f.runtime
          .selectFrom('auth_users')
          .select('id')
          .where('email', '=', inactiveEmail)
          .executeTakeFirstOrThrow();
        const businessBefore = await f.businessSnapshot();
        let address = 0;
        const login = (email: string, password: string) =>
          f.inject({
            method: 'POST',
            url: `/api/auth/${mode}/sign-in`,
            remoteAddress: `198.51.100.${++address}`,
            headers: mode === 'web' ? { origin: f.origin } : {},
            payload: { email, password },
          });
        const cases = [
          { email: f.email, password: 'synthetic-wrong-password', hash: 0 },
          {
            email: `${randomUUID()}@example.com`,
            password: f.password,
            hash: 1,
          },
          { email: inactiveEmail, password: f.password, hash: 0 },
          {
            email: inactiveEmail,
            password: 'synthetic-wrong-password',
            hash: 0,
          },
        ];
        const timings = cases.map(() => [] as number[]);
        let headers: Record<string, unknown> | undefined;
        for (let round = 0; round < 6; round++) {
          for (let offset = 0; offset < cases.length; offset++) {
            const index = (round + offset) % cases.length;
            const input = cases[index]!;
            passwordWork.hash.mockClear();
            passwordWork.verify.mockClear();
            const started = performance.now();
            const response = await login(input.email, input.password);
            timings[index]!.push(performance.now() - started);
            expect([response.statusCode, response.json()]).toEqual([
              401,
              { error: 'invalid_credentials' },
            ]);
            expect(passwordWork.hash).toHaveBeenCalledTimes(input.hash);
            expect(passwordWork.verify).toHaveBeenCalledTimes(1 - input.hash);
            expect(response.headers['set-cookie']).toBeUndefined();
            // Date and request correlation are unrelated to credential failures.
            const comparable = Object.fromEntries(
              Object.entries(response.headers).filter(
                ([key]) => !['date', 'x-request-id'].includes(key),
              ),
            );
            headers ??= comparable;
            expect(comparable).toEqual(headers);
          }
        }
        // Interleaved medians catch a fast rejection path without asserting equal
        // wall-clock durations on shared CI hosts. Work-path assertions above
        // additionally prove exactly one costly real/dummy operation per request.
        const median = (values: number[]) =>
          [...values].sort((a, b) => a - b)[3]!;
        const baseline = median(timings[0]!);
        for (const values of timings.slice(1)) {
          expect(median(values)).toBeGreaterThan(baseline / 4);
          expect(median(values)).toBeLessThan(baseline * 4);
        }
        expect(
          await f.runtime
            .selectFrom('auth_flows')
            .select('id')
            .where('user_id', 'in', [f.userId, inactiveUser.id])
            .execute(),
        ).toEqual([]);
        expect(
          await f.runtime
            .selectFrom('auth_sessions')
            .select('id')
            .where('user_id', 'in', [f.userId, inactiveUser.id])
            .execute(),
        ).toEqual([]);
        expect(await f.businessSnapshot()).toEqual(businessBefore);
      } finally {
        await f.close();
      }
    },
  );

  it('rate-limits web password attempts, even with the correct password', async () => {
    const f = await authFixture();
    try {
      const login = (password: string) =>
        f.inject({
          method: 'POST',
          url: '/api/auth/web/sign-in',
          headers: { origin: f.origin },
          payload: { email: f.email, password },
        });
      for (let attempt = 0; attempt < 3; attempt++)
        expect((await login('synthetic-wrong-password')).statusCode).toBe(401);
      const limited = await login(f.password);
      expect([limited.statusCode, limited.json()]).toEqual([
        429,
        { error: 'rate_limited' },
      ]);
    } finally {
      await f.close();
    }
  });

  it('issues a web cookie that lasts at most 30 minutes and is renewed for at most 30 minutes on use', async () => {
    const f = await authFixture();
    try {
      const pending = await f.web();
      const enrolled = await f.enroll(pending.cookie);
      const verified = await f.verify(pending.cookie, totp(enrolled.secret));
      expect(verified.statusCode, verified.body).toBe(200);
      const issued = maxAge(verified.headers['set-cookie']);
      expect(issued).toBeGreaterThan(1790);
      expect(issued).toBeLessThanOrEqual(1800);
      const used = await f.inject({
        url: '/api/auth/session',
        headers: { cookie: sessionCookie(verified), origin: f.origin },
      });
      expect(used.statusCode).toBe(200);
      const renewed = maxAge(used.headers['set-cookie']);
      expect(renewed).toBeGreaterThan(1790);
      expect(renewed).toBeLessThanOrEqual(1800);
      expect(
        Date.parse(used.json().expiresAt) - Date.now(),
      ).toBeLessThanOrEqual(1800000);
    } finally {
      await f.close();
    }
  });

  it('refuses a previously verified web session on its next request once the profile is inactive', async () => {
    const f = await authFixture();
    try {
      const pending = await f.web();
      const enrolled = await f.enroll(pending.cookie);
      const verified = await f.verify(pending.cookie, totp(enrolled.secret));
      expect(verified.statusCode, verified.body).toBe(200);
      const cookie = sessionCookie(verified);
      expect(
        (await f.inject({ url: '/api/auth/session', headers: { cookie } }))
          .statusCode,
      ).toBe(200);
      await withActor(f.owner, f.actorId, (trx) =>
        trx
          .updateTable('staff_profiles')
          .set({ active: false })
          .where('id', '=', f.staffId)
          .execute(),
      );
      const refused = await f.inject({
        url: '/api/auth/session',
        headers: { cookie },
      });
      expect([refused.statusCode, refused.json()]).toEqual([
        401,
        { error: 'unauthorized' },
      ]);
    } finally {
      await f.close();
    }
  });
});
