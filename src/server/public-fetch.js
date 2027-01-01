import { lookup } from 'node:dns';
import { request } from 'node:https';
import { BlockList, isIP } from 'node:net';

const LIMIT = 1e6;
const DEADLINE = 10000;

/** Every address that is not on the public internet. */
const PRIVATE = new BlockList();
for (const [network, bits] of [
  ['0.0.0.0', 8],
  ['10.0.0.0', 8],
  ['100.64.0.0', 10],
  ['127.0.0.0', 8],
  ['169.254.0.0', 16],
  ['172.16.0.0', 12],
  ['192.0.0.0', 24],
  ['192.168.0.0', 16],
  ['198.18.0.0', 15],
  ['224.0.0.0', 3],
])
  PRIVATE.addSubnet(network, bits, 'ipv4');
for (const [network, bits] of [
  ['::', 127],
  ['64:ff9b::', 96],
  ['fc00::', 7],
  ['fe80::', 10],
  ['ff00::', 8],
])
  PRIVATE.addSubnet(network, bits, 'ipv6');

export const isPublic = (address) =>
  !!isIP(address) && !PRIVATE.check(address, isIP(address) === 6 ? 'ipv6' : 'ipv4');

/** Resolves a name as usual, but fails when any of its addresses is private. */
function publicLookup(hostname, options, done) {
  lookup(hostname, options, (error, found, family) => {
    if (error) return done(error);
    const all = Array.isArray(found) ? found.map((f) => f.address) : [found];
    if (!all.length || !all.every(isPublic)) return done(Error('Not a public address'));
    done(null, found, family);
  });
}

/**
 * Fetches an address that a stranger chose, which is how Poppy learns who an agent is. A Worker
 * can't reach a private network, but a server can, so this reads `https` from public addresses
 * only. The address is checked as the connection is made, so a name can't change its answer
 * between the two. Redirects are not followed.
 */
export function publicFetch(address, { headers } = {}) {
  return new Promise((resolve, reject) => {
    const url = new URL(address),
      host = url.hostname.replace(/^\[|\]$/g, '');
    if (url.protocol !== 'https:' || (isIP(host) && !isPublic(host)))
      throw Error('Not a public address');
    const sent = request(
      url,
      { headers, lookup: publicLookup, signal: AbortSignal.timeout(DEADLINE) },
      (answer) => {
        const chunks = [];
        let size = 0;
        answer.on('data', (chunk) => {
          size += chunk.length;
          if (size > LIMIT) sent.destroy(Error('Answer too large'));
          else chunks.push(chunk);
        });
        answer.on('error', reject);
        answer.on('end', () =>
          resolve(
            new Response([204, 304].includes(answer.statusCode) ? null : Buffer.concat(chunks), {
              status: answer.statusCode,
            }),
          ),
        );
      },
    );
    sent.on('error', reject);
    sent.end();
  });
}
