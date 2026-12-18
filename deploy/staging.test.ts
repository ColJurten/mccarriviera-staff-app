import { spawn, spawnSync } from 'node:child_process';
import {
  cpSync,
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readlinkSync,
  statSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, test } from 'vitest';

const root = fileURLToPath(new URL('../', import.meta.url));
const script = join(root, 'deploy/staging/deploy.sh');
const registry = 'ghcr.io/synthetic/staging';
const revision = 'b'.repeat(40);
const previous = 'a'.repeat(40);
const read = (file: string) => readFileSync(join(root, file), 'utf8');
const directories: string[] = [];
afterEach(() => {
  for (const directory of directories.splice(0))
    rmSync(directory, { recursive: true, force: true });
});

function fixture(prior = true) {
  const directory = mkdtempSync(join(tmpdir(), 'mcr-deploy-'));
  directories.push(directory);
  const state = join(directory, 'state');
  const bin = join(directory, 'bin');
  mkdirSync(state);
  mkdirSync(bin);
  cpSync(join(root, 'deploy/fixtures/staging-docker.mjs'), join(bin, 'docker'));
  // An absolute Node path works with the restricted Compose environment.
  const mock = readFileSync(join(bin, 'docker'), 'utf8');
  writeFileSync(join(bin, 'docker'), `#!${process.execPath}\n${mock}`, {
    mode: 0o755,
  });
  chmodSync(join(bin, 'docker'), 0o755);
  writeFileSync(join(bin, 'sleep'), '#!/bin/sh\nexit 0\n', { mode: 0o755 });
  const envFile = join(directory, 'staging.env');
  writeFileSync(
    envFile,
    `STAGING_REGISTRY=${registry}\nAUTH_SECRET=synthetic\n`,
    {
      mode: 0o600,
    },
  );
  const bundle = (destination: string, commit: string) => {
    mkdirSync(join(destination, 'deploy/staging'), { recursive: true });
    for (const file of ['apply.sh', 'deploy.sh'])
      cpSync(
        join(root, 'deploy/staging', file),
        join(destination, 'deploy/staging', file),
      );
    cpSync(
      join(root, 'deploy/compose.staging.yml'),
      join(destination, 'deploy/compose.staging.yml'),
    );
    cpSync(
      join(root, 'deploy/postgres'),
      join(destination, 'deploy/postgres'),
      { recursive: true },
    );
    writeFileSync(
      join(destination, 'images.env'),
      [
        `API_IMAGE=${registry}/api@sha256:${commit[0]!.repeat(64)}`,
        `WEB_IMAGE=${registry}/web@sha256:${commit[0]!.repeat(64)}`,
        `MIGRATION_IMAGE=${registry}/migrations@sha256:${commit[0]!.repeat(64)}\n`,
      ].join('\n'),
    );
  };
  bundle(join(directory, 'release'), revision);
  if (prior) {
    const old = join(state, previous);
    bundle(old, previous);
    symlinkSync(old, join(state, 'current'));
  }
  const scenario = (options = {}) =>
    writeFileSync(
      join(directory, 'scenario.json'),
      JSON.stringify({ revision, ...options }),
    );
  scenario();
  const args = [script, '--env-file', envFile, '--state-dir', state];
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    PATH: `${bin}:${process.env.PATH}`,
  };
  const run = (...extra: string[]) =>
    spawnSync('bash', [...args, ...extra], {
      env,
      encoding: 'utf8',
      timeout: 10000,
    });
  const events = () =>
    existsSync(join(directory, 'events'))
      ? readFileSync(join(directory, 'events'), 'utf8')
          .trim()
          .split('\n')
          .map(
            (line) =>
              JSON.parse(line) as {
                args: string[];
                candidate?: boolean;
                postgresInit?: { path: string; mode: number; content: string };
              },
          )
      : [];
  return { directory, state, args, env, run, scenario, events, bundle };
}

describe('staging deployment transaction', () => {
  test('installs an absolute mode-644 init file before Compose; ignores caller/env overrides and preserves it across releases and pruning', () => {
    const f = fixture(false);
    f.env.STAGING_POSTGRES_INIT_FILE = '/synthetic/caller-override';
    writeFileSync(
      join(f.directory, 'staging.env'),
      `STAGING_POSTGRES_INIT_FILE=/synthetic/env-override\n`,
      { flag: 'a' },
    );
    expect(f.run().status).toBe(0);
    const installed = join(f.state, 'postgres-init.sh');
    const original = statSync(installed);
    const first = readlinkSync(join(f.state, 'current'));
    for (const commit of ['c'.repeat(40), 'd'.repeat(40)]) {
      f.bundle(join(f.directory, 'release'), commit);
      writeFileSync(
        join(f.directory, 'release/deploy/postgres/init.sh'),
        '# newer release must not replace the stable file\n',
      );
      f.scenario({ revision: commit });
      expect(f.run().status).toBe(0);
    }
    rmSync(first, { recursive: true });
    expect(statSync(installed).ino).toBe(original.ino);
    expect(readFileSync(installed, 'utf8')).toBe(
      read('deploy/postgres/init.sh'),
    );
    for (const event of f.events().filter((e) => e.args[0] === 'compose'))
      expect(event.postgresInit).toEqual({
        path: installed,
        mode: 0o644,
        content: read('deploy/postgres/init.sh'),
      });
    for (const event of f
      .events()
      .filter((e) => e.args.includes('up') && e.args.includes('postgres')))
      expect(event.args).toContain('--no-recreate');
  }, 10000);

  test.each(['directory', 'symlink', 'mode', 'install'])(
    'fails closed before Compose when stable init has an invalid %s',
    (kind) => {
      const f = fixture(false);
      const installed = join(f.state, 'postgres-init.sh');
      if (kind === 'directory') mkdirSync(installed);
      if (kind === 'symlink')
        symlinkSync(join(f.directory, 'missing'), installed);
      if (kind === 'mode')
        writeFileSync(installed, 'synthetic', { mode: 0o600 });
      if (kind === 'install') {
        writeFileSync(join(f.directory, 'bin/install'), '#!/bin/sh\nexit 1\n', {
          mode: 0o755,
        });
      }
      expect(f.run().status).not.toBe(0);
      expect(f.events().some((e) => e.args[0] === 'compose')).toBe(false);
    },
  );

  test('switches only after digest pulls, validation, migration and health; next poll is a no-op', () => {
    const f = fixture();
    const result = f.run();
    expect(result.status, result.stderr).toBe(0);
    expect(readlinkSync(join(f.state, 'current'))).toContain(revision);
    expect(readlinkSync(join(f.state, 'previous'))).toContain(previous);
    const events = f.events();
    const migration = events.findIndex((e) => e.args.at(-1) === 'migrate');
    const restart = events.findIndex(
      (e) => e.args.includes('up') && e.args.includes('api'),
    );
    expect(migration).toBeGreaterThan(0);
    expect(restart).toBeGreaterThan(migration);
    expect(
      events
        .slice(0, migration)
        .filter((e) => e.args.includes('up') && e.args.includes('api')),
    ).toEqual([]);
    const count = events.length;
    expect(f.run().status).toBe(0);
    expect(
      f
        .events()
        .slice(count)
        .some((e) => e.args.includes('compose')),
    ).toBe(false);
    expect(events.flatMap((e) => e.args)).not.toContain('down');
    expect(existsSync(join(f.state, 'pending'))).toBe(false);
  });

  test.each(['registry', 'pull', 'config', 'caddy', 'migration'])(
    '%s failure leaves previous applications and state untouched',
    (fail) => {
      const f = fixture();
      f.scenario({ fail });
      const result = f.run();
      expect(result.status).not.toBe(0);
      expect(readlinkSync(join(f.state, 'current'))).toContain(previous);
      expect(
        f
          .events()
          .filter((e) => e.args.includes('up') && e.args.includes('api')),
      ).toEqual([]);
      expect(result.stdout + result.stderr).not.toContain(
        'synthetic-sensitive-detail',
      );
      if (fail === 'migration')
        expect(existsSync(join(f.directory, 'migration-applied'))).toBe(true);
    },
  );

  test('an incomplete release manifest fails before changing services', () => {
    const f = fixture();
    writeFileSync(
      join(f.directory, 'release/images.env'),
      `API_IMAGE=${registry}/api@sha256:${'b'.repeat(64)}\n`,
    );
    expect(f.run().status).not.toBe(0);
    expect(f.events().some((e) => e.args.includes('up'))).toBe(false);
  });

  test.each(['restart', 'health'])(
    '%s failure restores previous digests/config and retains migrations',
    (fail) => {
      const f = fixture();
      f.scenario({ fail });
      const result = f.run();
      expect(result.status).not.toBe(0);
      expect(readlinkSync(join(f.state, 'current'))).toContain(previous);
      expect(readFileSync(join(f.directory, 'active'), 'utf8')).toBe(
        'previous',
      );
      expect(existsSync(join(f.directory, 'migration-applied'))).toBe(true);
      expect(existsSync(join(f.state, 'pending'))).toBe(false);
      expect(f.events().flatMap((e) => e.args)).not.toContain('down');
    },
  );

  test.each(['migration', 'restart', 'health'])(
    'does not retry the same bundle after %s failure; --retry permits an explicit attempt',
    (fail) => {
      const f = fixture();
      f.scenario({ fail });
      expect(f.run().status).not.toBe(0);
      const failed = readFileSync(join(f.state, 'failed'), 'utf8').trim();
      expect(failed).toContain(revision);
      const count = f.events().length;
      const poll = f.run();
      expect(poll.status, poll.stderr).toBe(0);
      expect(poll.stdout).toContain(
        'failed previously; waiting for a new release or --retry',
      );
      expect(
        f
          .events()
          .slice(count)
          .some((e) => e.args.includes('compose')),
      ).toBe(false);
      expect(readlinkSync(join(f.state, 'current'))).toContain(previous);
      expect(readFileSync(join(f.state, 'failed'), 'utf8').trim()).toBe(failed);
      f.scenario();
      expect(f.run('--retry').status).toBe(0);
      expect(readlinkSync(join(f.state, 'current'))).toBe(failed);
      expect(existsSync(join(f.state, 'failed'))).toBe(false);
    },
  );

  test('a different complete bundle clears a failed candidate without --retry', () => {
    const f = fixture();
    f.scenario({ fail: 'health' });
    expect(f.run().status).not.toBe(0);
    const next = 'c'.repeat(40);
    f.bundle(join(f.directory, 'release'), next);
    f.scenario({ revision: next });
    expect(f.run().status).toBe(0);
    expect(readlinkSync(join(f.state, 'current'))).toContain(next);
    expect(existsSync(join(f.state, 'failed'))).toBe(false);
  });

  test('a marker moving back to the current healthy bundle clears a different failure', () => {
    const f = fixture();
    expect(f.run().status).toBe(0);
    writeFileSync(join(f.state, 'failed'), '/synthetic/other-bundle\n');
    const count = f.events().length;
    expect(f.run().status).toBe(0);
    expect(existsSync(join(f.state, 'failed'))).toBe(false);
    expect(
      f
        .events()
        .slice(count)
        .some((e) => e.args.includes('compose')),
    ).toBe(false);
  });

  test('an interruption after the healthy state commit does not mark that release failed', () => {
    const f = fixture();
    expect(f.run().status).toBe(0);
    const current = readlinkSync(join(f.state, 'current'));
    writeFileSync(join(f.state, 'pending'), `${current}\n`);
    expect(f.run().status).toBe(0);
    expect(readlinkSync(join(f.state, 'current'))).toBe(current);
    expect(existsSync(join(f.state, 'failed'))).toBe(false);
    expect(existsSync(join(f.state, 'pending'))).toBe(false);
  });

  // Three CLI runs, including all failed health probes, need startup headroom
  // when this process-boundary test shares a runner with the app's DOM tests.
  test('first-start failure stops candidates and preserves the database', () => {
    const f = fixture(false);
    f.scenario({ fail: 'health' });
    expect(f.run().status).not.toBe(0);
    expect(
      f.events().some((e) => e.args.includes('stop') && e.args.includes('api')),
    ).toBe(true);
    expect(f.events().some((e) => e.args.includes('down'))).toBe(false);
    expect(existsSync(join(f.state, 'current'))).toBe(false);
    expect(existsSync(join(f.state, 'first-failed'))).toBe(true);
    f.scenario();
    expect(f.run().status).not.toBe(0);
    expect(f.run('--retry').status).toBe(0);
  }, 10000);

  test('failed recovery retains its marker for the next invocation', () => {
    const f = fixture();
    f.scenario({ fail: 'health', recoveryFails: true });
    expect(f.run().status).not.toBe(0);
    expect(existsSync(join(f.state, 'pending'))).toBe(true);
    f.scenario({ fail: 'registry' });
    expect(f.run().status).not.toBe(0);
    expect(existsSync(join(f.state, 'pending'))).toBe(false);
    expect(readFileSync(join(f.directory, 'active'), 'utf8')).toBe('previous');
  }, 10000);

  test('explicit compatible rollback skips historical migrations', () => {
    const f = fixture();
    expect(f.run('--rollback', revision).status).toBe(0);
    expect(f.events().some((e) => e.args.at(-1) === 'migrate')).toBe(false);
    expect(f.run('--rollback', 'invalid').status).not.toBe(0);
  });

  test.each(['SIGTERM', 'SIGKILL'] as const)(
    'recovers %s during a candidate restart',
    async (signal) => {
      const f = fixture();
      f.scenario({ hangRestart: true });
      const child = spawn('bash', f.args, { env: f.env, stdio: 'ignore' });
      const closed = new Promise((resolve) => child.once('close', resolve));
      try {
        for (
          let count = 0;
          !existsSync(join(f.directory, 'restarting'));
          count++
        ) {
          if (count > 300) throw new Error('Restart not reached');
          await new Promise((resolve) => setTimeout(resolve, 10));
        }
        child.kill(signal);
        await closed;
        if (signal === 'SIGKILL') {
          // The orphaned bounded CLI retains the lock until its operation exits.
          await new Promise((resolve) => setTimeout(resolve, 1600));
          expect(existsSync(join(f.state, 'pending'))).toBe(true);
          f.scenario({ fail: 'registry' });
          expect(f.run().status).not.toBe(0);
        }
        expect(readFileSync(join(f.directory, 'active'), 'utf8')).toBe(
          'previous',
        );
        expect(existsSync(join(f.state, 'pending'))).toBe(false);
        expect(readFileSync(join(f.state, 'failed'), 'utf8')).toContain(
          revision,
        );
        f.scenario();
        const count = f.events().length;
        expect(f.run().status).toBe(0);
        expect(
          f
            .events()
            .slice(count)
            .some((e) => e.args.includes('compose')),
        ).toBe(false);
      } finally {
        child.kill('SIGKILL');
        await closed;
      }
    },
    10000,
  );

  test('a contended lock returns without querying the registry', async () => {
    const f = fixture();
    const holder = spawn('flock', [
      '--no-fork',
      join(f.state, 'deploy.lock'),
      'sh',
      '-c',
      `touch '${f.directory}/locked'; exec /bin/sleep 5`,
    ]);
    const closed = new Promise((resolve) => holder.once('close', resolve));
    try {
      while (!existsSync(join(f.directory, 'locked')))
        await new Promise((resolve) => setTimeout(resolve, 10));
      expect(f.run().status).toBe(0);
      expect(f.events()).toEqual([]);
    } finally {
      holder.kill('SIGTERM');
      await closed;
    }
  });
});

test('staging has isolated proxy peers, no published ports or automatic seed', () => {
  const compose = read('deploy/compose.staging.yml');
  expect(compose).not.toMatch(/ports:|seed|build:|:latest\b/);
  expect(compose).toContain('postgres:17.11-bookworm');
  expect(compose).toContain('profiles: [tools]');
  expect(compose).toContain('TRUSTED_PROXY_IP: 172.30.43.10');
  expect(compose).toContain('ipv4_address: 172.30.44.11');
  expect(read('deploy/caddy/Caddyfile.staging')).toContain(
    'trusted_proxies static 172.30.44.11/32',
  );
  expect(read('deploy/caddy/api.staging.caddy')).toContain(
    'header_up X-Forwarded-For {client_ip}',
  );
  expect(read('deploy/staging/apply.sh')).not.toMatch(
    /dbmate down|down -v|db:seed/,
  );
});

test('CI builds PR images without pushing and promotes a complete private main release', () => {
  const workflow = read('.github/workflows/ci.yml');
  const build = read('.github/actions/staging-images/action.yml');
  expect(workflow).not.toContain('self-hosted');
  expect(workflow).toContain('needs: check');
  expect(
    build.match(
      /push: \$\{\{ inputs.publish == 'true' && github.event_name == 'push' && github.ref == 'refs\/heads\/main' \}\}/g,
    ),
  ).toHaveLength(4);
  expect(workflow).toContain('git ls-remote origin refs/heads/main');
  expect(workflow).toContain('test "$visibility" = private');
  expect(build.indexOf('id: release')).toBeGreaterThan(
    build.indexOf('id: migrations'),
  );
});
