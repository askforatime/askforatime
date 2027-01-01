import { createServer } from 'node:http';

const MAX_BODY = 1e6;

/** The guest's address: what the nearest proxy saw, or the connection when there is none. */
const addressOf = (req) =>
  String(req.headers['x-forwarded-for'] ?? '')
    .split(',')
    .at(-1)
    .trim() ||
  req.socket.remoteAddress ||
  'unknown';

async function bodyOf(req) {
  if (req.method === 'GET' || req.method === 'HEAD') return undefined;
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > MAX_BODY) return null;
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

/**
 * Serves `answer(request)`, written for a Worker, over plain HTTP. A proxy in front of it does
 * HTTPS, so the scheme is the one in `origin`. The `Host` header is kept, because the service
 * answers only at its own address.
 */
export function serve(answer, origin) {
  const scheme = new URL(origin).protocol + '//';
  return createServer(async (req, res) => {
    const plain = (status, text) =>
      res.writeHead(status, { 'Content-Type': 'text/plain', Connection: 'close' }).end(text);
    try {
      if (req.url === '/healthz') return plain(200, 'ok');
      const { host } = req.headers;
      if (!req.url.startsWith('/') || !host || !URL.canParse(scheme + host + req.url))
        return plain(400, 'Bad request');
      const body = await bodyOf(req);
      if (body === null) return plain(413, 'Body too large');
      const headers = new Headers();
      for (let i = 0; i < req.rawHeaders.length; i += 2)
        headers.append(req.rawHeaders[i], req.rawHeaders[i + 1]);
      // Cloudflare's name for it, which the service reads. Never taken from the request.
      headers.set('CF-Connecting-IP', addressOf(req));
      const response = await answer(
        new Request(scheme + host + req.url, { method: req.method, headers, body }),
      );
      const { 'set-cookie': _, ...rest } = Object.fromEntries(response.headers);
      const cookies = response.headers.getSetCookie();
      res.writeHead(response.status, { ...rest, ...(cookies.length && { 'Set-Cookie': cookies }) });
      res.end(Buffer.from(await response.arrayBuffer()));
    } catch (error) {
      console.error('Request failed:', error?.diagnostic ?? error?.name);
      if (!res.headersSent) plain(500, 'Something went wrong');
      else res.destroy();
    }
  });
}
