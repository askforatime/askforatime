/**
 * Ask for a time on a server of your own: the same service a Worker runs, on Node with one
 * SQLite file. compose.yaml runs it with HTTPS in front; docs/guides/self-host.md has the steps.
 *
 *   PUBLIC_ORIGIN=https://book.example.com node src/server/main.js
 *
 * It reads the settings a Worker would (see src/service.js) from the environment, and `HOST`,
 * `PORT` and `DATA_DIR`, where the ledger is kept. It speaks plain HTTP to a proxy.
 */
import { join } from 'node:path';
import { createService } from '../service.js';
import { serve } from './http.js';
import { publicFetch } from './public-fetch.js';
import { FileStorage } from './storage.js';

const { HOST = '127.0.0.1', PORT = '8787', DATA_DIR = 'data' } = process.env;

function stop(message) {
  console.error(message);
  process.exit(1);
}

/** The link's address with nothing after the host. Only a test on this computer may skip HTTPS. */
function publicOrigin() {
  const given = process.env.PUBLIC_ORIGIN ?? '';
  const url = URL.canParse(given) && new URL(given);
  if (!url || !(url.protocol === 'https:' || url.hostname === 'localhost'))
    stop('Set PUBLIC_ORIGIN to your link, such as https://book.example.com');
  return url.origin;
}

const origin = publicOrigin();
let storage;
try {
  storage = new FileStorage(join(DATA_DIR, 'askforatime.sqlite'));
} catch (error) {
  stop(
    /locked/.test(error.message)
      ? 'Another copy is already running on ' + DATA_DIR + '. Stop it first.'
      : 'Can’t open the ledger in ' + DATA_DIR + ': ' + error.message,
  );
}
const working = new Set();
const defer = (work) => {
  const done = Promise.resolve(work)
    .catch((error) => console.error('Background work failed:', error?.name))
    .finally(() => working.delete(done));
  working.add(done);
};
const service = createService(
  storage,
  { ...process.env, PUBLIC_ORIGIN: origin },
  { defer, fetcher: publicFetch },
);

const server = serve((request) => service.fetch(request), origin);
server.on('error', (error) => stop('Can’t listen on ' + HOST + ':' + PORT + ': ' + error.code));
server.listen(Number(PORT), HOST, () => {
  const code = service.codeToShow?.();
  console.log('Ask for a time is running for ' + origin);
  if (code) console.log('\nSet up your link:\n\n  ' + origin + '/setup?code=' + code + '\n');
  storage.onAlarm(() => service.alarm());
});

for (const signal of ['SIGINT', 'SIGTERM'])
  process.once(signal, () => {
    // Answers and mail already under way get a few seconds to finish.
    const finish = () => Promise.all(working).then(() => (storage.close(), process.exit(0)));
    server.close(finish);
    server.closeIdleConnections();
    setTimeout(() => process.exit(0), 8000).unref();
  });
