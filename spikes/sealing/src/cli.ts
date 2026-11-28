import { parseArgs } from 'node:util';
import { outputPath } from './common.js';
import { stamp } from './stamp.js';
import { seal } from './seal.js';
import { serve } from './serve.js';
const { positionals, values } = parseArgs({
  args: process.argv.slice(2).filter((a) => a !== '--'),
  allowPositionals: true,
  options: {
    out: { type: 'string' },
    library: { type: 'string' },
    tsa: { type: 'string' },
    drawing: { type: 'string' },
  },
});
const out = outputPath(values.out);
try {
  if (positionals[0] === 'stamp') console.log(await stamp(out, values.drawing));
  else if (positionals[0] === 'seal') {
    if (values.library !== 'pyhanko' && values.library !== 'node')
      throw new Error('Select --library pyhanko|node');
    console.log(await seal(out, values.library, values.tsa));
  } else if (positionals[0] === 'serve') {
    const server = await serve(out);
    console.log('Synthetic pad at http://127.0.0.1:43131');
    for (const signal of ['SIGINT', 'SIGTERM'])
      process.once(signal, () => server.close());
  } else throw new Error('Use stamp, seal or serve');
} catch (error) {
  console.error(error instanceof Error ? error.message : 'Spike failed');
  process.exitCode = 1;
}
