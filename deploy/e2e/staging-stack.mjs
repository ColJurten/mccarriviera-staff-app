// Disposable acceptance. No real tunnel, registry, secrets or customer data.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import {
  cp,
  mkdir,
  mkdtemp,
  readFile,
  rm,
  stat,
  writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath, URL } from 'node:url';

const root = fileURLToPath(new URL('../..', import.meta.url));
const directory = await mkdtemp(path.join(tmpdir(), 'mcr-staging-'));
const project = `mcr-staging-test-${randomBytes(4).toString('hex')}`;
const envFile = path.join(directory, 'staging.env');
const secret = () => randomBytes(32).toString('hex');
const config = {
  POSTGRES_PASSWORD: secret(),
  MCR_DB_PASSWORD: secret(),
  MCR_API_DB_PASSWORD: secret(),
  AUTH_SECRET: secret(),
  CLOUDFLARE_TUNNEL_TOKEN: 'synthetic-unused',
  S3_ACCESS_KEY_ID: `GK${randomBytes(12).toString('hex')}`,
  S3_SECRET_ACCESS_KEY: secret(),
  GARAGE_RPC_SECRET: secret(),
  S3_ENDPOINT: 'https://s3.fr-par.scw.cloud',
  S3_REGION: 'garage',
  S3_INCOMING_BUCKET: 'incoming',
  S3_CONDITION_PHOTOS_BUCKET: 'condition-photos',
  S3_CLIENT_DOCUMENTS_BUCKET: 'client-documents',
  S3_VEHICLE_DOCUMENTS_BUCKET: 'vehicle-documents',
  S3_SIGNATURES_BUCKET: 'signatures',
  S3_CONTRACT_PDFS_BUCKET: 'contract-pdfs',
  API_IMAGE: `${project}-api`,
  WEB_IMAGE: `${project}-web`,
  MIGRATION_IMAGE: `${project}-migrations`,
  STAGING_FIXTURE_DIR: directory,
  STAGING_POSTGRES_INIT_FILE: path.join(directory, 'state/postgres-init.sh'),
};
const base = [
  'compose',
  '-p',
  project,
  '--project-directory',
  path.join(root, 'deploy'),
  '--env-file',
  envFile,
  '-f',
  'deploy/compose.staging.yml',
];
const fixture = ['-f', 'deploy/fixtures/compose.staging-test.yml'];
const probes = new Set();
const run = (binary, args, { input, quiet = false, env = {} } = {}) =>
  new Promise((resolve, reject) => {
    let output = '';
    const child = spawn(
      'timeout',
      ['--signal=TERM', '--kill-after=10', '240', binary, ...args],
      {
        cwd: root,
        env: { ...process.env, ...env },
        stdio: ['pipe', 'pipe', 'pipe'],
      },
    );
    child.stdout.on('data', (data) => {
      output += data;
      if (!quiet) process.stdout.write(data);
    });
    child.stderr.on('data', (data) => {
      if (!quiet) process.stderr.write(data);
    });
    child.stdin.end(input);
    child.once('error', reject);
    child.once('exit', (code) =>
      code === 0
        ? resolve(output.trim())
        : reject(new Error(`${binary} failed (${code})`)),
    );
  });
const compose = (...args) => run('docker', [...base, ...fixture, ...args]);
const sql = (query) =>
  run(
    'docker',
    [
      ...base,
      ...fixture,
      'exec',
      '-T',
      'postgres',
      'psql',
      '-U',
      'mcr',
      '-d',
      'mcr',
      '-At',
      '-c',
      query,
    ],
    { quiet: true },
  );
let cleaning;
const cleanup = () =>
  (cleaning ??= (async () => {
    for (const name of probes)
      await run('docker', ['rm', '-f', name], { quiet: true }).catch(() => {});
    await compose(
      'down',
      '-v',
      '--rmi',
      'local',
      '--remove-orphans',
      '--timeout',
      '10',
    ).catch(() => {});
    await run('docker', ['image', 'rm', `${project}-release`], {
      quiet: true,
    }).catch(() => {});
    await rm(directory, { recursive: true, force: true });
  })());
for (const signal of ['SIGINT', 'SIGTERM'])
  process.once(signal, () => {
    void cleanup().finally(() => process.exit(1));
  });
try {
  await writeFile(
    envFile,
    Object.entries(config)
      .map(([k, v]) => `${k}=${v}`)
      .join('\n') + '\n',
    { mode: 0o600 },
  );
  await cp(
    path.join(root, 'deploy/fixtures/staging-tunnel.mjs'),
    path.join(directory, 'tunnel.mjs'),
  );
  // Validate the actual production Compose file before applying test substitutions.
  await run('docker', [...base, 'config', '--quiet']);
  const badCompose = path.join(directory, 'invalid.yml');
  await writeFile(
    badCompose,
    'services:\n  invalid:\n    unknown_compose_key: true\n',
  );
  await assert.rejects(
    run('docker', ['compose', '-f', badCompose, 'config', '--quiet'], {
      quiet: true,
    }),
  );

  // Check real unit syntax with an isolated, installed executable path.
  const serviceFile = path.join(directory, 'mcr-staging.service');
  const timerFile = path.join(directory, 'mcr-staging.timer');
  const service = await readFile(
    path.join(root, 'deploy/staging/mcr-staging.service'),
    'utf8',
  );
  await writeFile(
    serviceFile,
    service.replace(
      '/opt/mcr-staging/deploy.sh',
      path.join(root, 'deploy/staging/deploy.sh'),
    ),
  );
  await cp(path.join(root, 'deploy/staging/mcr-staging.timer'), timerFile);
  await run('systemd-analyze', ['verify', serviceFile, timerFile]);
  await writeFile(
    serviceFile,
    service.replace(
      '/opt/mcr-staging/deploy.sh',
      '/nonexistent-staging-test-executable',
    ),
  );
  await assert.rejects(
    run('systemd-analyze', ['verify', serviceFile, timerFile], { quiet: true }),
  );
  process.stdout.write(
    'Compose and systemd positive/negative validation passed.\n',
  );

  await compose('build', 'api', 'caddy', 'migrate', 'garage-init');
  await compose(
    'run',
    '--rm',
    '--no-deps',
    'caddy',
    'caddy',
    'validate',
    '--config',
    '/etc/caddy/Caddyfile',
  );
  const badCaddy = path.join(directory, 'invalid.Caddyfile');
  await writeFile(badCaddy, ':80 {\n unknown_caddy_directive\n}\n');
  await assert.rejects(
    run(
      'docker',
      [
        'run',
        '--rm',
        '-v',
        `${badCaddy}:/etc/caddy/Caddyfile:ro`,
        config.WEB_IMAGE,
        'caddy',
        'validate',
        '--config',
        '/etc/caddy/Caddyfile',
      ],
      { quiet: true },
    ),
  );
  await run('docker', [
    'build',
    '-f',
    'deploy/staging/Dockerfile',
    '--build-arg',
    `REVISION=${'b'.repeat(40)}`,
    '--build-arg',
    'REGISTRY=ghcr.io/synthetic/staging',
    '--build-arg',
    `API_DIGEST=sha256:${'a'.repeat(64)}`,
    '--build-arg',
    `WEB_DIGEST=sha256:${'b'.repeat(64)}`,
    '--build-arg',
    `MIGRATION_DIGEST=sha256:${'c'.repeat(64)}`,
    '-t',
    `${project}-release`,
    '.',
  ]);
  const manifest = await run(
    'docker',
    ['run', '--rm', `${project}-release`, 'cat', '/release/images.env'],
    { quiet: true },
  );
  assert.equal(manifest.split('\n').length, 3);
  // The documented VM bootstrap copies files from a release, not a checkout.
  const bootstrap = `${project}-bootstrap`;
  const bootstrapDir = path.join(directory, 'bootstrap');
  await mkdir(bootstrapDir);
  probes.add(bootstrap);
  await run('docker', ['create', '--name', bootstrap, `${project}-release`]);
  await run('docker', [
    'cp',
    `${bootstrap}:/release/deploy/staging/.`,
    bootstrapDir,
  ]);
  await run('docker', ['rm', bootstrap]);
  probes.delete(bootstrap);
  for (const file of [
    'deploy.sh',
    'mcr-staging.service',
    'mcr-staging.timer',
  ]) {
    assert.equal(
      await readFile(path.join(bootstrapDir, file), 'utf8'),
      await readFile(path.join(root, 'deploy/staging', file), 'utf8'),
    );
  }
  const deployedSeed = path.join(bootstrapDir, 'seed.mjs');
  assert.equal(
    await readFile(deployedSeed, 'utf8'),
    await readFile(path.join(root, 'db/scripts/seed.mjs'), 'utf8'),
  );

  // Exercise the real deployer's installer from an extracted bundle. Compose
  // uses that bundle while the bind source lives outside all release paths.
  const firstRelease = path.join(directory, 'releases/first');
  await mkdir(firstRelease, { recursive: true });
  await run('docker', ['create', '--name', bootstrap, `${project}-release`]);
  probes.add(bootstrap);
  await run('docker', ['cp', `${bootstrap}:/release/.`, firstRelease]);
  await run('docker', ['rm', bootstrap]);
  probes.delete(bootstrap);
  const stateDir = path.join(directory, 'state');
  await mkdir(stateDir);
  const prepare = (release) =>
    run('bash', [path.join(release, 'deploy/staging/apply.sh'), 'prepare'], {
      env: {
        STAGING_ENV_FILE: envFile,
        STAGING_STATE_DIR: stateDir,
        STAGING_POSTGRES_INIT_FILE: '/ignored/caller/path',
      },
    });
  await prepare(firstRelease);
  const initialStat = await stat(config.STAGING_POSTGRES_INIT_FILE);
  assert.equal(initialStat.mode & 0o777, 0o644);
  base[base.length - 1] = path.join(firstRelease, 'deploy/compose.staging.yml');

  await compose('up', '-d', '--no-recreate', '--wait', 'postgres', 'garage');
  await compose('run', '--rm', '--no-deps', 'garage-init');
  await compose('run', '--rm', '--no-deps', 'migrate');
  await compose('run', '--rm', '--no-deps', 'migrate');
  await compose(
    'up',
    '-d',
    '--no-deps',
    '--wait',
    'api',
    'caddy',
    'cloudflared',
  );
  assert.equal(
    await sql(
      'SELECT (SELECT count(*) FROM staff_profiles) + (SELECT count(*) FROM vehicles) + (SELECT count(*) FROM clients) + (SELECT count(*) FROM auth_users)',
    ),
    '0',
  );

  let number = 0;
  const probe = async (network, ip, source) => {
    const name = `${project}-probe-${++number}`;
    probes.add(name);
    const result = await run(
      'docker',
      [
        'run',
        '--rm',
        '-i',
        '--name',
        name,
        '--network',
        `${project}_${network}`,
        '--ip',
        ip,
        'node:22.21.1-bookworm-slim',
        'node',
        '--input-type=module',
      ],
      { input: source, quiet: true },
    );
    probes.delete(name);
    return result;
  };
  const request = `import assert from 'node:assert/strict';
    import http from 'node:http';
    async function request(hostname, port, path, headers={}, body) {
      return new Promise((resolve,reject) => {
        const r=http.request({hostname,port,path,method:body?'POST':'GET',headers,timeout:10000}, response=>{
          let text=''; response.on('data', c=>text+=c); response.on('end',()=>resolve({status:response.statusCode,headers:response.headers,body:text}));
        });
        r.on('error',reject); r.on('timeout',()=>r.destroy(new Error('Probe timeout'))); r.end(body);
      });
    }
    const login = JSON.stringify({email:'unknown@example.invalid',password:'synthetic-invalid-password'});
  `;
  const budget = (
    hostname,
    port,
    modes = ['normal', 'normal', 'normal', 'normal'],
  ) =>
    request +
    `
    for (const [i,mode] of ${JSON.stringify(modes)}.entries()) {
      const response=await request('${hostname}',${port},'/api/auth/native/sign-in',{
        'Content-Type':'application/json','CF-Connecting-IP':'203.0.113.'+(i+1),
        'X-Forwarded-For':'198.51.100.'+(i+1)+', 192.0.2.1',
        'Forwarded':'for=198.51.100.'+(i+1),'X-Forwarded-Proto':'http',
        'X-Forwarded-Host':'forged.invalid','x-fixture-edge-mode':mode
      },login);
      assert.equal(response.status,i===3?429:401);
    }
  `;
  await probe('tunnel', '172.30.44.20', budget('cloudflared', 8080));
  await probe(
    'tunnel',
    '172.30.44.21',
    budget('cloudflared', 8080, ['normal']),
  );
  await probe('tunnel', '172.30.44.22', budget('caddy', 80));
  await probe('tunnel', '172.30.44.23', budget('caddy', 80, ['normal']));
  await probe('proxy', '172.30.43.22', budget('api', 3001));
  await probe('proxy', '172.30.43.23', budget('api', 3001, ['normal']));
  await probe(
    'tunnel',
    '172.30.44.24',
    budget('cloudflared', 8080, [
      'missing',
      'malformed',
      'missing',
      'malformed',
    ]),
  );
  await probe(
    'tunnel',
    '172.30.44.25',
    request +
      `
    for (const path of ['/', '/vehicles/synthetic', '/api/health', '/api', '/api/missing']) {
      const r=await request('cloudflared',8080,path);
      assert.equal(r.headers['strict-transport-security'],'max-age=31536000');
      assert.equal(r.headers['x-frame-options'],'DENY');
      assert.equal(r.headers['x-content-type-options'],'nosniff');
      assert.equal(r.headers['referrer-policy'],'no-referrer');
      assert.ok(r.headers['content-security-policy'].includes("script-src 'self';"));
      assert.ok(!/unsafe-eval|unsafe-inline/.test(r.headers['content-security-policy']));
      assert.equal(r.status,path==='/api'?404:path==='/api/missing'?401:200);
      if(path.startsWith('/api')) assert.equal(r.headers['cache-control'],'no-store');
    }
  `,
  );
  process.stdout.write(
    'Real tunnel → Caddy → API IP budgets, forged/missing/malformed headers and HTTPS-origin headers passed.\n',
  );

  // The runtime has no automatic seed. Invoke the guarded script explicitly.
  const ownerURL = `postgresql://mcr:${config.MCR_DB_PASSWORD}@postgres:5432/mcr?sslmode=disable`;
  const seedEnv = path.join(directory, 'seed.env');
  await writeFile(seedEnv, `MIGRATION_DATABASE_URL=${ownerURL}\n`, {
    mode: 0o600,
  });
  const seed = [
    'run',
    '--rm',
    '--network',
    `${project}_backend`,
    '--env-file',
    seedEnv,
    '--mount',
    `type=bind,src=${deployedSeed},target=/app/api/seed.mjs,readonly`,
  ];
  await assert.rejects(
    run('docker', [...seed, config.API_IMAGE, 'node', '/app/api/seed.mjs'], {
      quiet: true,
    }),
  );
  await run('docker', [
    ...seed,
    '-e',
    'DB_DISPOSABLE=1',
    config.API_IMAGE,
    'node',
    '/app/api/seed.mjs',
  ]);
  await rm(seedEnv);
  assert.equal(await sql('SELECT count(*) FROM vehicles'), '2');
  const password = secret();
  await writeFile(path.join(directory, 'password'), password, { mode: 0o600 });
  const bootstrapOutput = await compose(
    'run',
    '--rm',
    '--no-deps',
    '--user',
    `${process.getuid()}:${process.getgid()}`,
    '-v',
    `${path.join(directory, 'password')}:/run/staff-password:ro`,
    '-e',
    `MIGRATION_DATABASE_URL=${ownerURL}`,
    'api',
    'pnpm',
    '--filter',
    '@mccarriviera/api',
    'staff',
    'create',
    '--bootstrap',
    '--email',
    'staging-agent@example.invalid',
    '--name',
    'Synthetic Agent',
    '--password-file',
    '/run/staff-password',
  );
  // VM operators keep the image's default node uid (1000). A root helper
  // changes only this synthetic file's numeric owner, as in the runbook.
  const passwordMount = `type=bind,src=${path.join(directory, 'password')},target=/run/staff-password`;
  await run('docker', [
    'run',
    '--rm',
    '--network',
    'none',
    '--user',
    '0:0',
    '--mount',
    passwordMount,
    config.API_IMAGE,
    'node',
    '-e',
    "require('node:fs').chownSync('/run/staff-password',1000,1000)",
  ]);
  await run('docker', [
    'run',
    '--rm',
    '--network',
    'none',
    '--mount',
    `${passwordMount},readonly`,
    config.API_IMAGE,
    'node',
    '-e',
    "const fs=require('node:fs'),s=fs.statSync('/run/staff-password');if(process.getuid()!==1000||s.uid!==1000||(s.mode&0o777)!==0o600||!fs.readFileSync('/run/staff-password','utf8'))process.exit(1)",
  ]);
  // Follow the documented docker-run operator path too, using protected env
  // files and the default node user. Later accounts must name an actor.
  const actor = bootstrapOutput.match(/Staff profile: ([a-f0-9-]{36})/)?.[1];
  assert.ok(actor);
  const staffEnv = path.join(directory, 'staff-owner.env');
  await writeFile(
    staffEnv,
    `MIGRATION_DATABASE_URL=${ownerURL}\nDATABASE_URL=${ownerURL}\n`,
    { mode: 0o600 },
  );
  await run('docker', [
    'run',
    '--rm',
    '--network',
    `${project}_backend`,
    '--env-file',
    envFile,
    '--env-file',
    staffEnv,
    '-e',
    'AUTH_BASE_URL=https://stg.renotech.work',
    '-e',
    'AUTH_TRUSTED_ORIGINS=https://stg.renotech.work',
    '-e',
    `S3_HEALTH_BUCKET=${config.S3_CONDITION_PHOTOS_BUCKET}`,
    '--mount',
    `${passwordMount},readonly`,
    config.API_IMAGE,
    'pnpm',
    '--filter',
    '@mccarriviera/api',
    'staff',
    'create',
    '--actor',
    actor,
    '--email',
    'operator-agent@example.invalid',
    '--name',
    'Synthetic Operator',
    '--password-file',
    '/run/staff-password',
  ]);
  await rm(staffEnv);
  await rm(path.join(directory, 'password'));
  await probe(
    'tunnel',
    '172.30.44.30',
    request +
      `
    const response=await request('cloudflared',8080,'/api/auth/web/sign-in',{
      'Content-Type':'application/json','Origin':'https://stg.renotech.work',
      'X-Forwarded-Proto':'http','X-Forwarded-Host':'forged.invalid'
    },JSON.stringify({email:'staging-agent@example.invalid',password:${JSON.stringify(password)}}));
    assert.equal(response.status,200);
    const cookies=response.headers['set-cookie'];
    assert.ok(cookies.some(c=>c.startsWith('__Host-mcr-flow=')));
    for(const c of cookies){assert.ok(c.includes('; Secure;'));assert.ok(c.includes('; HttpOnly;'));assert.ok(c.includes('; SameSite=Strict;'));assert.ok(!/Domain=/i.test(c));}
  `,
  );

  // Real partial migration failure retains committed compatible DDL while the
  // previous API/Caddy stay up. Never reverse or restore the schema.
  const migrations = path.join(directory, 'migrations');
  await cp(path.join(root, 'db/migrations'), migrations, { recursive: true });
  await writeFile(
    path.join(migrations, '20990101000001_compatible.sql'),
    '-- migrate:up\nCREATE TABLE staging_forward_probe (id integer PRIMARY KEY);\n-- migrate:down\nDROP TABLE staging_forward_probe;\n',
  );
  await writeFile(
    path.join(migrations, '20990101000002_fail.sql'),
    '-- migrate:up\nSELECT 1 / 0;\n-- migrate:down\nSELECT 1;\n',
  );
  await assert.rejects(
    compose(
      'run',
      '--rm',
      '--no-deps',
      '-v',
      `${migrations}:/app/db/migrations:ro`,
      'migrate',
    ),
  );
  assert.equal(
    await sql(
      "SELECT count(*) FROM schema_migrations WHERE version='20990101000001'",
    ),
    '1',
  );
  const health = () =>
    probe(
      'tunnel',
      '172.30.44.31',
      request +
        `assert.equal((await request('cloudflared',8080,'/api/health')).status,200);`,
    );
  await health();
  // Three release configurations share one PostgreSQL container. After the
  // first bundle is obsolete/pruned, restart it with its original bind mount.
  const postgresId = await compose('ps', '-q', 'postgres');
  for (const name of ['second', 'third']) {
    const release = path.join(directory, 'releases', name);
    await cp(firstRelease, release, { recursive: true });
    await prepare(release);
    base[base.length - 1] = path.join(release, 'deploy/compose.staging.yml');
    await compose('up', '-d', '--no-recreate', '--wait', 'postgres');
    await compose(
      'up',
      '-d',
      '--no-deps',
      '--wait',
      'api',
      'caddy',
      'cloudflared',
    );
  }
  await rm(firstRelease, { recursive: true });
  assert.equal(
    (await stat(config.STAGING_POSTGRES_INIT_FILE)).ino,
    initialStat.ino,
  );
  assert.equal(await compose('ps', '-q', 'postgres'), postgresId);
  await compose('restart', 'postgres');
  await compose('up', '-d', '--no-recreate', '--wait', 'postgres');
  assert.equal(await compose('ps', '-q', 'postgres'), postgresId);
  assert.equal(await sql('SELECT count(*) FROM vehicles'), '2');
  assert.equal(await sql('SELECT count(*) FROM auth_users'), '2');
  assert.equal(
    await sql("SELECT to_regclass('staging_forward_probe')"),
    'staging_forward_probe',
  );
  await health();
  process.stdout.write(
    'Stable init mount survived three releases, obsolete bundle pruning and PostgreSQL restart with data retained.\n',
  );
  await compose('stop', 'api');
  await probe(
    'tunnel',
    '172.30.44.32',
    request +
      `const r=await request('cloudflared',8080,'/api/health'); assert.equal(r.status,502); assert.equal(r.headers['cache-control'],'no-store'); assert.equal(r.headers['x-frame-options'],'DENY');`,
  );
  await compose('up', '-d', '--no-deps', '--force-recreate', '--wait', 'api');
  await health();
  assert.equal(
    await sql("SELECT to_regclass('staging_forward_probe')"),
    'staging_forward_probe',
  );
  process.stdout.write(
    'Empty startup, explicit guarded seed, secure __Host- cookies and retained forward migration after failure/restart passed.\n',
  );
} finally {
  await cleanup();
}
