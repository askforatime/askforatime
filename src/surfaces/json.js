import { Refusal } from '../core/refusal.js';

const MAX_BODY = 128 * 1024;

/** Reads a request body with a hard size limit. */
export async function readBody(request, limit = MAX_BODY) {
  if (Number(request.headers.get('Content-Length') ?? 0) > limit)
    throw new Refusal(413, 'Body too large');
  if (!request.body) throw new Refusal(400, 'Missing body');
  const reader = request.body.getReader(),
    chunks = [];
  let n = 0;
  while (true) {
    const next = await reader.read();
    if (next.done) break;
    n += next.value.byteLength;
    if (n > limit) {
      await reader.cancel();
      throw new Refusal(413, 'Body too large');
    }
    chunks.push(next.value);
  }
  const body = new Uint8Array(n);
  let i = 0;
  for (const chunk of chunks) {
    body.set(chunk, i);
    i += chunk.byteLength;
  }
  return new TextDecoder().decode(body);
}
/** Reads a JSON body. A browser cannot send this content type across origins without asking first. */
export async function readJson(request) {
  if (request.headers.get('Content-Type')?.split(';')[0].trim() !== 'application/json')
    throw new Refusal(415, 'Send application/json');
  try {
    return JSON.parse(await readBody(request));
  } catch (error) {
    if (error instanceof Refusal) throw error;
    throw new Refusal(400, 'Body is not valid JSON');
  }
}
export function json(body, status = 200, headers = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'private, no-store',
      'X-Content-Type-Options': 'nosniff',
      'X-Robots-Tag': 'noindex',
      ...headers,
    },
  });
}
/** A public, read-only document that describes the service. Safe to fetch from any origin. */
export function publicDocument(body, type = 'application/json') {
  return new Response(typeof body === 'string' ? body : JSON.stringify(body, null, 2), {
    headers: {
      'Content-Type': type + '; charset=utf-8',
      'Cache-Control': 'public, max-age=300',
      'Access-Control-Allow-Origin': '*',
      'X-Content-Type-Options': 'nosniff',
    },
  });
}
export function refusalJson(error) {
  const refusal = error instanceof Refusal ? error : undefined;
  return json(
    {
      error: {
        code: refusal?.code ?? 'unavailable',
        message: refusal?.message ?? 'The calendar is temporarily unavailable. Try again shortly.',
        ...(refusal?.fields && { fields: refusal.fields }),
      },
    },
    refusal?.status ?? 503,
  );
}
