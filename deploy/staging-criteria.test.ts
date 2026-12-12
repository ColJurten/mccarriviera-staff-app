// Ticket #43 acceptance criteria not covered by the transaction or stack tests.
// US-004 part 2b; ADR-0016, ADR-0019, ADR-0021, ADR-0022.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, test } from 'vitest';

const root = fileURLToPath(new URL('../', import.meta.url));
const read = (file: string) => readFileSync(join(root, file), 'utf8');
const compose = read('deploy/compose.staging.yml');

// The top-level blocks of one service in compose.staging.yml.
function service(name: string) {
  const match = compose.match(
    new RegExp(`^ {2}${name}:\\n((?: {4}.*\\n|\\n)*)`, 'm'),
  );
  expect(match, name).not.toBeNull();
  return match![1]!;
}
const networks = (name: string) => {
  const body = service(name);
  const inline = body.match(/^ {4}networks: \[(.*)\]$/m);
  if (inline) return inline[1]!.split(',').map((n) => n.trim());
  return [...body.matchAll(/^ {6}([a-z-]+):$/gm)].map((m) => m[1]!);
};

describe('AC1: CI images tagged by commit', () => {
  const workflow = read('.github/workflows/ci.yml');
  test.each(['api', 'web', 'migrations', 'release'])(
    '%s is tagged with the full commit SHA in GHCR',
    (image) => {
      expect(workflow).toContain(
        `tags: \${{ steps.names.outputs.registry }}/${image}:\${{ github.sha }}`,
      );
    },
  );

  test('the web image is the staging Caddy target with the shared headers', () => {
    expect(workflow).toMatch(
      /file: deploy\/caddy\/Dockerfile\n\s+target: staging/,
    );
    const dockerfile = read('deploy/caddy/Dockerfile');
    expect(dockerfile).toContain('COPY deploy/caddy/*.caddy /etc/caddy/');
    expect(dockerfile).toMatch(
      /FROM base AS staging\nCOPY deploy\/caddy\/Caddyfile.staging/,
    );
    expect(read('deploy/caddy/Caddyfile.staging')).toContain(
      'import security-headers.caddy',
    );
  });

  test('registry login happens only for pushes to main', () => {
    expect(workflow).toMatch(
      /docker\/login-action@v3\n\s+if: github.event_name == 'push' && github.ref == 'refs\/heads\/main'/,
    );
  });
});

describe('AC2: staging stack and external secrets', () => {
  test('runs Caddy/web, API, PostgreSQL 17, cloudflared and an on-demand migration job only', () => {
    const names = [...compose.matchAll(/^ {2}([a-z-]+):\n {4}image:/gm)].map(
      (m) => m[1],
    );
    expect(names.sort()).toEqual(
      ['api', 'caddy', 'cloudflared', 'migrate', 'postgres'].sort(),
    );
    expect(service('postgres')).toMatch(/image: postgres:17\.\d+-bookworm/);
    expect(service('cloudflared')).toMatch(
      /image: cloudflare\/cloudflared:\d{4}\.\d+\.\d+/,
    );
    expect(service('migrate')).toContain('profiles: [tools]');
  });

  test('the tunnel client shares only the tunnel network with Caddy', () => {
    expect(networks('cloudflared')).toEqual(['tunnel']);
    expect(networks('caddy').sort()).toEqual(['proxy', 'tunnel']);
    expect(networks('api')).not.toContain('tunnel');
    expect(networks('postgres')).toEqual(['backend']);
    expect(compose).toMatch(/^ {2}backend:\n {4}internal: true$/m);
  });

  test('reads no env file from the repository and lists every input in .env.example', () => {
    expect(compose).not.toMatch(/env_file:/);
    const example = read('.env.example');
    const inputs = new Set(
      [...compose.matchAll(/\$\{([A-Z][A-Z0-9_]*)/g)].map((m) => m[1]!),
    );
    expect(inputs.size).toBeGreaterThan(10);
    for (const name of inputs)
      expect(example, name).toMatch(new RegExp(`^${name}=`, 'm'));
  });

  test('secrets are required interpolations, never literal values', () => {
    for (const name of [
      'POSTGRES_PASSWORD',
      'MCR_DB_PASSWORD',
      'MCR_API_DB_PASSWORD',
      'AUTH_SECRET',
      'S3_ACCESS_KEY_ID',
      'S3_SECRET_ACCESS_KEY',
      'CLOUDFLARE_TUNNEL_TOKEN',
    ]) {
      expect(compose, name).toContain(`\${${name}:?`);
      expect(read('.env.example'), name).toMatch(new RegExp(`^${name}=$`, 'm'));
    }
  });
});

describe('AC4: no self-hosted runner (F-35)', () => {
  const directory = join(root, '.github/workflows');
  const workflows = readdirSync(directory).filter((f) => /\.ya?ml$/.test(f));

  test.each(workflows)('%s runs only on GitHub-hosted runners', (file) => {
    const text = readFileSync(join(directory, file), 'utf8');
    expect(text).not.toMatch(/self-hosted/i);
    const labels = [...text.matchAll(/runs-on:\s*(.+)$/gm)].map((m) =>
      m[1]!.trim(),
    );
    for (const label of labels)
      expect(label).toMatch(/^(ubuntu|windows|macos)-[\w.-]+$/);
  });

  test('the VM instructions install no runner', () => {
    const readme = read('deploy/README.md');
    expect(readme).toContain(
      'Never install a GitHub Actions runner on this VM',
    );
    expect(readme).not.toMatch(/actions-runner|config\.sh --url/);
  });
});

describe('AC6: no automatic seed', () => {
  test('neither the release bundle nor the timer path can seed', () => {
    for (const file of [
      'deploy/compose.staging.yml',
      'deploy/staging/deploy.sh',
      'deploy/staging/apply.sh',
      'deploy/staging/Dockerfile',
      'deploy/staging/mcr-staging.service',
    ])
      expect(read(file), file).not.toMatch(/db:seed|seed\.mjs|DB_DISPOSABLE/);
  });
});

describe('AC7: deploy/README.md staging runbook', () => {
  const readme = read('deploy/README.md');
  const staging = readme.slice(readme.indexOf('## Staging pull deployment'));

  test.each([
    ['VM requirements', /### VM and registry requirements/],
    ['environment file', /\/etc\/mcr\/staging\.env/],
    ['tunnel service URL', /`http:\/\/caddy:80`/],
    ['public hostname', /`stg\.renotech\.work`/],
    ['first start', /### First start and timer installation/],
    ['deploy log', /journalctl -u mcr-staging\.service/],
    ['commit rollback', /deploy\.sh --rollback FULL_40_CHARACTER_COMMIT_SHA/],
    ['24-hour incoming lifecycle', /`incoming` must have[\s\S]*`Days=1`/],
    [
      'delete only in three buckets',
      /delete only in `client-documents`, `vehicle-documents`, `incoming`/,
    ],
    ['manual breaking-change procedure', /\*\*separate manual procedure\*\*/],
    ['edge TLS decision', /auto_https off/],
  ])('documents %s', (_topic, pattern) => {
    expect(staging).toMatch(pattern);
  });

  test.each([
    'condition-photos',
    'client-documents',
    'vehicle-documents',
    'signatures',
    'contract-pdfs',
    'incoming',
  ])('names the staging %s bucket', (bucket) => {
    expect(staging).toContain(`\`mcr-staging-${bucket}\``);
  });
});

describe('AC8: validation runs in CI', () => {
  test('CI runs the staging validation suite, which checks Compose, Caddy and systemd', () => {
    expect(read('.github/workflows/ci.yml')).toContain(
      'pnpm --filter @mccarriviera/deploy test:staging',
    );
    const harness = read('deploy/e2e/staging-stack.mjs');
    expect(harness).toContain("'config', '--quiet'");
    expect(harness).toMatch(/'caddy',\s*'validate'/);
    expect(harness).toMatch(/'systemd-analyze', \['verify'/);
  });
});
