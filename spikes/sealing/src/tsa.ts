// Both clients use the same transparent loopback relay to respect FreeTSA's 1 request/s policy.
// Only RFC3161 request/response bytes pass through; it never fabricates a token.
import { createServer } from 'node:http';
import { setTimeout } from 'node:timers/promises';
export async function timestampRelay(upstream: string) {
  const target = new URL(upstream);
  if (
    !['https:', 'http:'].includes(target.protocol) ||
    target.username ||
    target.password
  )
    throw new Error('Invalid public TSA URL');
  let chain = Promise.resolve();
  // Space the first request too, so sequential CLI invocations respect the IP limit.
  let last = Date.now();
  let requests = 0;
  const server = createServer((req, res) => {
    chain = chain
      .then(async () => {
        const chunks: Buffer[] = [];
        let size = 0;
        for await (const chunk of req) {
          size += chunk.length;
          if (size > 8192) throw new Error('TSA request too large');
          chunks.push(chunk);
        }
        await setTimeout(Math.max(0, 1100 - (Date.now() - last)));
        last = Date.now();
        requests++;
        const response = await fetch(target, {
          method: 'POST',
          headers: { 'Content-Type': 'application/timestamp-query' },
          body: Buffer.concat(chunks),
          signal: AbortSignal.timeout(20000),
        });
        if (!response.ok) throw new Error('TSA refused request');
        const body = Buffer.from(await response.arrayBuffer());
        if (
          body.length > 1024 * 1024 ||
          !response.headers
            .get('content-type')
            ?.startsWith('application/timestamp-reply')
        )
          throw new Error('Invalid TSA response');
        res
          .writeHead(200, { 'Content-Type': 'application/timestamp-reply' })
          .end(body);
      })
      .catch(() => {
        res.writeHead(502).end();
      });
  });
  server.requestTimeout = 30000;
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  const address = server.address();
  if (!address || typeof address === 'string')
    throw new Error('Relay address unavailable');
  return {
    url: `http://127.0.0.1:${address.port}`,
    requests: () => requests,
    close: async () => {
      server.closeAllConnections();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    },
  };
}
