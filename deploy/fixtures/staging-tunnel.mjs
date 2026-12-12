// Emulates the edge resolving the socket address, then cloudflared's peer.
// Test-only control modes exercise an absent/malformed edge header.
import http from 'node:http';

http
  .createServer((request, reply) => {
    const headers = {
      ...request.headers,
      'cf-connecting-ip': request.socket.remoteAddress,
    };
    if (headers['x-fixture-edge-mode'] === 'missing')
      delete headers['cf-connecting-ip'];
    if (headers['x-fixture-edge-mode'] === 'malformed')
      headers['cf-connecting-ip'] = 'not-an-ip';
    delete headers['x-fixture-edge-mode'];
    const upstream = http.request(
      {
        hostname: 'caddy',
        port: 80,
        method: request.method,
        path: request.url,
        headers,
        timeout: 10000,
      },
      (response) => {
        reply.writeHead(response.statusCode, response.headers);
        response.pipe(reply);
      },
    );
    upstream.on('error', () => {
      reply.writeHead(502);
      reply.end();
    });
    upstream.on('timeout', () => upstream.destroy());
    request.pipe(upstream);
  })
  .listen(8080, '0.0.0.0');
