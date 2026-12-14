// Docker boundary for deployment transaction tests. All data is synthetic.
import {
  appendFileSync,
  cpSync,
  readFileSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join } from 'node:path';
import process from 'node:process';
import { setTimeout } from 'node:timers';

const directory = dirname(dirname(process.argv[1]));
const scenario = JSON.parse(readFileSync(join(directory, 'scenario.json')));
const args = process.argv.slice(2);
let bundle;
if (args[0] === 'compose') {
  const files = args.flatMap((arg, index) =>
    arg === '--env-file' ? [args[index + 1]] : [],
  );
  bundle = dirname(files.at(-1));
}
const candidate = bundle?.includes(scenario.revision);
appendFileSync(
  join(directory, 'events'),
  JSON.stringify({
    args,
    bundle,
    candidate,
    postgresInit: bundle
      ? {
          path: process.env.STAGING_POSTGRES_INIT_FILE,
          mode: statSync(process.env.STAGING_POSTGRES_INIT_FILE).mode & 0o777,
          content: readFileSync(process.env.STAGING_POSTGRES_INIT_FILE, 'utf8'),
        }
      : undefined,
  }) + '\n',
);
const fail = () => {
  process.stderr.write('synthetic-sensitive-detail-must-not-be-logged\n');
  process.exit(1);
};
if (args[0] === 'pull') {
  if (scenario.fail === 'registry') fail();
  if (scenario.fail === 'pull' && args[1].includes('/web@')) fail();
} else if (args[0] === 'run' && args.includes('validate')) {
  if (scenario.fail === 'caddy') fail();
} else if (args[0] === 'image') {
  if (args.includes('{{.Id}}'))
    process.stdout.write('sha256:' + 'd'.repeat(64));
  else process.stdout.write(scenario.revision);
} else if (args[0] === 'create') {
  process.stdout.write('synthetic-container');
} else if (args[0] === 'cp') {
  cpSync(join(directory, 'release'), args[2], { recursive: true });
} else if (bundle) {
  if (args.includes('config') && scenario.fail === 'config') fail();
  if (args.includes('validate') && scenario.fail === 'caddy') fail();
  if (args.at(-1) === 'migrate') {
    writeFileSync(join(directory, 'migration-applied'), 'compatible migration');
    if (scenario.fail === 'migration') fail();
  }
  if (args.includes('up') && args.includes('api')) {
    writeFileSync(
      join(directory, 'active'),
      candidate ? 'candidate' : 'previous',
    );
    if (candidate && scenario.hangRestart) {
      writeFileSync(join(directory, 'restarting'), '1');
      await new Promise((resolve) => setTimeout(resolve, 1500));
    }
    if (candidate && scenario.fail === 'restart') fail();
  }
  if (args.includes('exec')) {
    if (candidate && scenario.fail === 'health') fail();
    if (!candidate && scenario.recoveryFails) fail();
  }
}
