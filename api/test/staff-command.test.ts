import { constants } from 'node:fs';
import { afterEach, expect, test, vi } from 'vitest';

const { open, create, close } = vi.hoisted(() => ({
  open: vi.fn(),
  create: vi.fn(),
  close: vi.fn(),
}));
vi.mock('node:fs/promises', () => ({ open }));
vi.mock('../src/config.js', () => ({ readConfig: () => ({}) }));
vi.mock('../src/db.js', () => ({
  createDatabase: () => ({ db: {}, close }),
}));
vi.mock('../src/staff-admin.js', async (original) => ({
  ...(await original<typeof import('../src/staff-admin.js')>()),
  createStaffAdmin: () => ({ create }),
}));

const exitCode = process.exitCode;
afterEach(() => {
  process.exitCode = exitCode;
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  vi.resetAllMocks();
  vi.resetModules();
});

async function command() {
  vi.stubEnv('MIGRATION_DATABASE_URL', 'postgresql://synthetic@localhost/mcr');
  vi.spyOn(process, 'argv', 'get').mockReturnValue([
    process.execPath,
    'staff.ts',
    'create',
    '--bootstrap',
    '--email',
    'staff@example.invalid',
    '--name',
    'Synthetic Staff',
    '--password-file',
    '/private/synthetic-password',
  ]);
  const stdout = vi.spyOn(process.stdout, 'write').mockReturnValue(true);
  const stderr = vi.spyOn(process.stderr, 'write').mockReturnValue(true);
  await import('../scripts/staff.js');
  return { stdout, stderr };
}

test.each(['open', 'read'])(
  'reports only password_file_unreadable for EACCES during %s, even when tests run as root',
  async (operation) => {
    const error = Object.assign(
      new Error('EACCES /private/synthetic-password secret-value'),
      { code: 'EACCES' },
    );
    const file = {
      stat: vi
        .fn()
        .mockResolvedValue({ isFile: () => true, mode: 0o600, size: 32 }),
      readFile: vi.fn().mockRejectedValue(error),
      close: vi.fn(),
    };
    if (operation === 'open') open.mockRejectedValue(error);
    else open.mockResolvedValue(file);
    const { stdout, stderr } = await command();
    expect(process.exitCode).toBe(1);
    expect(stdout).not.toHaveBeenCalled();
    expect(stderr.mock.calls).toEqual([
      ['Staff command failed: password_file_unreadable.\n'],
    ]);
    expect(open).toHaveBeenCalledWith(
      '/private/synthetic-password',
      constants.O_RDONLY | constants.O_NOFOLLOW,
    );
    expect(create).not.toHaveBeenCalled();
    expect(close).toHaveBeenCalledOnce();
    if (operation === 'read') expect(file.close).toHaveBeenCalledOnce();
  },
);

test.each([
  { mode: 0o640, size: 32, regular: true },
  { mode: 0o600, size: 1025, regular: true },
  { mode: 0o600, size: 32, regular: false },
])(
  'retains protected bounded regular-file checks (%j)',
  async ({ mode, size, regular }) => {
    const file = {
      stat: vi.fn().mockResolvedValue({ isFile: () => regular, mode, size }),
      readFile: vi.fn(),
      close: vi.fn(),
    };
    open.mockResolvedValue(file);
    const { stderr } = await command();
    expect(stderr.mock.calls).toEqual([
      ['Staff command failed: password_file_unprotected.\n'],
    ]);
    expect(create).not.toHaveBeenCalled();
    expect(file.readFile).not.toHaveBeenCalled();
    expect(file.close).toHaveBeenCalledOnce();
  },
);
