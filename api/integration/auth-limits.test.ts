import { createHmac } from 'node:crypto';
import { sql } from 'kysely';
import { describe, expect, it } from 'vitest';
import { buildApp } from '../src/app.js';
import { createAuthentication, FLOW_COOKIE } from '../src/auth.js';
import { authFixture, totp } from './auth-fixture.js';

type Fixture = Awaited<ReturnType<typeof authFixture>>;
type Mode = 'native' | 'web';
const caddy = '192.0.2.10';
const wrongPassword = 'synthetic-wrong-password';
const failure = (response: { statusCode: number; json: () => unknown }) =>
  expect([response.statusCode, response.json()]).toEqual([
    401,
    { error: 'invalid_credentials' },
  ]);
const limited = (response: { statusCode: number; json: () => unknown }) =>
  expect([response.statusCode, response.json()]).toEqual([
    429,
    { error: 'rate_limited' },
  ]);
const secondApp = (f: Fixture) =>
  buildApp(
    {
      database: async () => {},
      storage: async () => {},
      timeoutMs: 1000,
      trustedProxyIp: caddy,
      auth: createAuthentication(f.runtime, f.config),
    },
    {
      write: (line) => {
        f.logs.push(line);
      },
    },
  );

// Each request gets a fresh synthetic client address unless a test pins one.
// This lets account protection be exercised independently of the HTTP IP cap.
function client(f: Fixture) {
  let address = 0;
  const request = (
    mode: Mode,
    endpoint: 'sign-in' | 'enroll' | 'verify',
    payload: Record<string, string>,
    flowToken?: string,
    app = f.app,
    ip = `203.0.113.${++address}`,
  ) =>
    app.inject({
      method: 'POST',
      url: `/api/auth/${mode}/${endpoint}`,
      remoteAddress: caddy,
      headers: {
        'x-forwarded-for': ip,
        ...(mode === 'web'
          ? {
              origin: f.origin,
              ...(flowToken ? { cookie: `${FLOW_COOKIE}=${flowToken}` } : {}),
            }
          : {}),
      },
      payload: {
        ...payload,
        ...(mode === 'native' && flowToken ? { flowToken } : {}),
      },
    });
  const signIn = (
    mode: Mode,
    password = f.password,
    email = f.email,
    app = f.app,
  ) => request(mode, 'sign-in', { email, password }, undefined, app);
  return {
    request,
    signIn,
    async challenge(mode: Mode, app = f.app) {
      const response = await signIn(mode, f.password, f.email, app);
      expect(response.statusCode).toBe(200);
      expect(response.json().next).toBe('challenge');
      return mode === 'native'
        ? (response.json().flowToken as string)
        : response.cookies.find((cookie) => cookie.name === FLOW_COOKIE)!.value;
    },
  };
}

function wrongTotp(secret: string) {
  // Avoid a chance match, including across a 30-second boundary during a test.
  const accepted = new Set(
    [-2, -1, 0, 1, 2].map((step) => totp(secret, Date.now() + step * 30000)),
  );
  let code = 0;
  while (accepted.has(code.toString().padStart(6, '0'))) code++;
  return code.toString().padStart(6, '0');
}

const factorState = (f: Fixture) =>
  f.runtime
    .selectFrom('auth_two_factors')
    .select(['failed_verification_count', 'locked_until'])
    .where('user_id', '=', f.userId)
    .executeTakeFirstOrThrow();

describe('IP-only password limits and password-gated factor protection (#38)', () => {
  it('separates clients behind Caddy but ignores forged preceding hops and untrusted forwarding', async () => {
    const f = await authFixture(caddy);
    const login = (ip: string, forwarded: string) =>
      f.inject({
        method: 'POST',
        url: '/api/auth/native/sign-in',
        remoteAddress: ip,
        headers: { 'x-forwarded-for': forwarded },
        payload: { email: f.email, password: f.password },
      });
    try {
      await f.resetLimits();
      for (let attempt = 0; attempt < 3; attempt++)
        expect((await login(caddy, '198.51.100.1')).statusCode).toBe(200);
      limited(await login(caddy, '203.0.113.8, 198.51.100.1'));
      expect((await login(caddy, '198.51.100.2')).statusCode).toBe(200);
      expect(
        (await login('::ffff:192.0.2.10', '198.51.100.9')).statusCode,
      ).toBe(200);
      for (let attempt = 0; attempt < 3; attempt++)
        expect(
          (await login('192.0.2.11', `198.51.100.${attempt + 1}`)).statusCode,
        ).toBe(200);
      limited(await login('192.0.2.11', '203.0.113.9, 198.51.100.10'));
    } finally {
      await f.close();
    }
  });

  it('allows both password transports after 50 distributed failures for the same enrolled account', async () => {
    const f = await authFixture(caddy);
    const second = await secondApp(f);
    const c = client(f);
    try {
      await f.native();
      await f.resetLimits();
      const businessBefore = await f.businessSnapshot();
      for (let n = 0; n < 50; n++)
        failure(
          await c.signIn(
            n % 2 ? 'web' : 'native',
            wrongPassword,
            n % 2 ? f.email.toUpperCase() : f.email,
            n % 3 ? f.app : second.app,
          ),
        );
      const results = await Promise.all(
        Array.from({ length: 4 }, (_, n) =>
          c.signIn(n % 2 ? 'web' : 'native', wrongPassword),
        ),
      );
      results.forEach(failure);
      for (const mode of ['native', 'web'] as const) {
        const flow = await c.challenge(mode, second.app);
        expect(
          (
            await second.app.inject({
              url: '/api/auth/session',
              headers:
                mode === 'native'
                  ? { authorization: `Bearer ${flow}` }
                  : { cookie: `${FLOW_COOKIE}=${flow}` },
            })
          ).statusCode,
        ).toBe(401);
      }
      const counters = await f.runtime
        .selectFrom('auth_rate_limits')
        .selectAll()
        .execute();
      const accountKey = createHmac('sha256', f.config.AUTH_SECRET)
        .update(`account-password:${f.email}`)
        .digest('hex');
      expect(counters.some((row) => row.key === accountKey)).toBe(false);
      expect(JSON.stringify(counters)).not.toContain(f.email);
      for (const row of counters) expect(row.key).toMatch(/^[a-f0-9]{64}$/);
      expect(await factorState(f)).toEqual({
        failed_verification_count: 0,
        locked_until: null,
      });
      expect(await f.businessSnapshot()).toEqual(businessBefore);
    } finally {
      await second.app.close();
      await f.close();
    }
  }, 30000);

  it('keeps atomic IP budgets shared across transports, mapped IPv4 and IPv6 /64, with persistence and recovery', async () => {
    const f = await authFixture(caddy);
    let second = await secondApp(f);
    const c = client(f);
    try {
      await f.resetLimits();
      const login = (
        mode: Mode,
        ip: string,
        app = f.app,
        password = wrongPassword,
      ) =>
        c.request(
          mode,
          'sign-in',
          { email: f.email, password },
          undefined,
          app,
          ip,
        );
      const results = await Promise.all([
        login('native', '198.51.100.1'),
        login('web', '::ffff:198.51.100.1'),
        login('native', '198.51.100.1', second.app),
        login('web', '198.51.100.1', second.app),
      ]);
      expect(results.map((r) => r.statusCode).sort()).toEqual([
        401, 401, 401, 429,
      ]);
      await second.app.close();
      second = await secondApp(f);
      limited(await login('native', '198.51.100.1', second.app, f.password));
      expect(
        (await login('native', '198.51.100.2', second.app, f.password))
          .statusCode,
      ).toBe(200);
      for (let n = 1; n <= 3; n++)
        expect(
          (
            await login(
              n % 2 ? 'native' : 'web',
              `2001:db8:0:1::${n}`,
              f.app,
              f.password,
            )
          ).statusCode,
        ).toBe(200);
      limited(
        await login('web', '2001:0db8:0:1::ffff', second.app, f.password),
      );
      expect(
        (await login('web', '2001:db8:0:2::1', second.app, f.password))
          .statusCode,
      ).toBe(200);
      await f.owner
        .updateTable('auth_rate_limits')
        .set({
          window_started_at: sql<Date>`clock_timestamp() - interval '11 seconds'`,
        })
        .execute();
      expect(
        (await login('web', '198.51.100.1', second.app, f.password)).statusCode,
      ).toBe(200);
    } finally {
      await second.app.close();
      await f.close();
    }
  });

  it('shares the factor IP budget across enrollment, TOTP, backup codes and transports, independently of passwords', async () => {
    const f = await authFixture(caddy);
    const second = await secondApp(f);
    const c = client(f);
    const ip = '198.51.100.50';
    try {
      await f.native();
      await f.resetLimits();
      const native = await c.challenge('native');
      const web = await c.challenge('web');
      // Even an enrollment refusal consumes the same IP request budget.
      expect(
        (
          await c.request(
            'native',
            'enroll',
            { password: f.password },
            native,
            f.app,
            ip,
          )
        ).statusCode,
      ).toBe(401);
      expect(
        (
          await c.request(
            'native',
            'verify',
            { kind: 'totp', code: wrongTotp(f.factor().secret) },
            native,
            f.app,
            ip,
          )
        ).statusCode,
      ).toBe(401);
      expect(
        (
          await c.request(
            'web',
            'verify',
            { kind: 'backup', code: 'synthetic-wrong-backup' },
            web,
            second.app,
            ip,
          )
        ).statusCode,
      ).toBe(401);
      limited(
        await c.request(
          'web',
          'verify',
          { kind: 'totp', code: totp(f.factor().secret) },
          web,
          second.app,
          ip,
        ),
      );
      expect((await factorState(f)).failed_verification_count).toBe(2);
      expect(
        (
          await c.request(
            'native',
            'sign-in',
            { email: f.email, password: f.password },
            undefined,
            second.app,
            ip,
          )
        ).statusCode,
      ).toBe(200);
      await f.owner
        .updateTable('auth_rate_limits')
        .set({
          window_started_at: sql<Date>`clock_timestamp() - interval '11 seconds'`,
        })
        .execute();
      expect(
        (
          await c.request(
            'web',
            'verify',
            { kind: 'totp', code: totp(f.factor().secret) },
            web,
            second.app,
            ip,
          )
        ).statusCode,
      ).toBe(200);
    } finally {
      await second.app.close();
      await f.close();
    }
  });

  it('keeps failed enrollment work rolled back without blocking later correct enrollment or sign-in passwords', async () => {
    const f = await authFixture(caddy);
    const c = client(f);
    try {
      await f.resetLimits();
      const start = await c.signIn('native');
      const flow = start.json().flowToken as string;
      const factorCount = async () =>
        (
          await f.runtime
            .selectFrom('auth_two_factors')
            .select('id')
            .where('user_id', '=', f.userId)
            .execute()
        ).length;
      for (let n = 0; n < 6; n++) {
        const response = await c.request(
          'native',
          'enroll',
          { password: wrongPassword },
          flow,
        );
        expect([response.statusCode, response.json()]).toEqual([
          401,
          { error: 'invalid_factor' },
        ]);
        expect(await factorCount()).toBe(0);
      }
      const enrolled = await c.request(
        'native',
        'enroll',
        { password: f.password },
        flow,
      );
      expect(enrolled.statusCode).toBe(200);
      const storedFlow = () =>
        f.runtime
          .selectFrom('auth_flows')
          .select('internal_cookie')
          .where('user_id', '=', f.userId)
          .where('mode', '=', 'native')
          .executeTakeFirstOrThrow();
      const before = await storedFlow();
      for (let n = 0; n < 4; n++) {
        failure(await c.signIn('web', wrongPassword));
        expect(
          (
            await c.request(
              'native',
              'enroll',
              { password: wrongPassword },
              flow,
            )
          ).statusCode,
        ).toBe(401);
      }
      expect(
        (await storedFlow()).internal_cookie === before.internal_cookie,
      ).toBe(true);
      expect(await factorCount()).toBe(1);
      expect(
        (await c.request('native', 'enroll', { password: f.password }, flow))
          .statusCode,
      ).toBe(200);
      expect((await c.signIn('web')).statusCode).toBe(200);
      expect((await c.signIn('native')).statusCode).toBe(200);
    } finally {
      await f.close();
    }
  });

  it('persists ten consecutive TOTP/backup failures across challenges, transports and app instances, then recovers after 15 minutes', async () => {
    const f = await authFixture(caddy);
    let second: Awaited<ReturnType<typeof secondApp>> | undefined;
    const c = client(f);
    try {
      await f.native();
      await f.resetLimits();
      const businessBefore = await f.businessSnapshot();
      for (let n = 0; n < 10; n++) {
        if (n === 5) second = await secondApp(f);
        const mode = n % 2 ? 'web' : 'native';
        const app = second?.app ?? f.app;
        const flow = await c.challenge(mode, app);
        const response = await c.request(
          mode,
          'verify',
          n % 2
            ? { kind: 'backup', code: 'synthetic-wrong-backup' }
            : { kind: 'totp', code: wrongTotp(f.factor().secret) },
          flow,
          app,
        );
        expect([response.statusCode, response.json()]).toEqual([
          401,
          { error: 'invalid_factor' },
        ]);
        const state = await factorState(f);
        expect(state.failed_verification_count).toBe(n + 1);
        if (n < 9) expect(state.locked_until).toBeNull();
      }
      const locked = await factorState(f);
      const remaining = locked.locked_until!.getTime() - Date.now();
      expect(remaining).toBeGreaterThan(890000);
      expect(remaining).toBeLessThanOrEqual(900000);
      await second!.app.close();
      second = await secondApp(f);
      // A correct password still starts a challenge while the factor is locked.
      for (const mode of ['native', 'web'] as const) {
        const flow = await c.challenge(mode, second.app);
        for (const [kind, code] of [
          ['totp', totp(f.factor().secret)],
          ['backup', f.factor().backupCodes[0]!],
        ])
          limited(
            await c.request(
              mode,
              'verify',
              { kind: kind!, code: code! },
              flow,
              second.app,
            ),
          );
      }
      expect(await factorState(f)).toEqual(locked);
      await f.owner
        .updateTable('auth_two_factors')
        .set({
          locked_until: sql<Date>`clock_timestamp() - interval '1 second'`,
        })
        .where('user_id', '=', f.userId)
        .execute();
      for (const mode of ['native', 'web'] as const) {
        const flow = await c.challenge(mode, second.app);
        const response = await c.request(
          mode,
          'verify',
          mode === 'native'
            ? { kind: 'totp', code: totp(f.factor().secret) }
            : { kind: 'backup', code: f.factor().backupCodes[0]! },
          flow,
          second.app,
        );
        expect(response.statusCode).toBe(200);
        expect(await factorState(f)).toEqual({
          failed_verification_count: 0,
          locked_until: null,
        });
      }
      expect(await f.businessSnapshot()).toEqual(businessBefore);
    } finally {
      await second?.app.close();
      await f.close();
    }
  });

  it('invalidates a challenge after five failures and resets consecutive account failures on a successful new challenge', async () => {
    const f = await authFixture(caddy);
    const c = client(f);
    try {
      await f.native();
      await f.resetLimits();
      const flow = await c.challenge('native');
      for (let n = 0; n < 5; n++)
        expect(
          (
            await c.request(
              'native',
              'verify',
              { kind: 'totp', code: wrongTotp(f.factor().secret) },
              flow,
            )
          ).statusCode,
        ).toBe(401);
      expect((await factorState(f)).failed_verification_count).toBe(5);
      for (let n = 0; n < 2; n++) {
        const rejected = await c.request(
          'native',
          'verify',
          { kind: 'totp', code: totp(f.factor().secret) },
          flow,
        );
        expect([rejected.statusCode, rejected.json()]).toEqual([
          401,
          { error: 'invalid_factor' },
        ]);
      }
      expect((await factorState(f)).failed_verification_count).toBe(5);
      const replacement = await c.challenge('web');
      expect(
        (
          await c.request(
            'web',
            'verify',
            { kind: 'totp', code: totp(f.factor().secret) },
            replacement,
          )
        ).statusCode,
      ).toBe(200);
      expect(await factorState(f)).toEqual({
        failed_verification_count: 0,
        locked_until: null,
      });
      const next = await c.challenge('native');
      expect(
        (
          await c.request(
            'native',
            'verify',
            { kind: 'backup', code: 'synthetic-wrong-backup' },
            next,
          )
        ).statusCode,
      ).toBe(401);
      expect((await factorState(f)).failed_verification_count).toBe(1);
    } finally {
      await f.close();
    }
  });
});
