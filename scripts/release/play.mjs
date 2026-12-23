import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';

const HOST = 'https://androidpublisher.googleapis.com';
const APP = '/androidpublisher/v3/applications/com.askforatime.app/edits';
/** Google's name for internal testing. This script knows no other track, so it can't go public. */
const TRACK = 'qa';

/**
 * Sends a signed bundle to Google Play's internal testing. An app whose store listing isn't
 * finished only takes drafts, so there the release waits as a draft in Play Console.
 */
export async function sendToInternalTesting(bundle, token, fetch = globalThis.fetch) {
  const call = async (method, path, body, type = 'application/json') => {
    const response = await fetch(HOST + path, {
      method,
      headers: { Authorization: 'Bearer ' + token, ...(body && { 'Content-Type': type }) },
      body,
    });
    const answer = await response.json().catch(() => ({}));
    if (!response.ok)
      throw new Error(
        `Google Play: ${answer.error?.message ?? response.status} (${method} ${path})`,
      );
    return answer;
  };
  const { id } = await call('POST', APP);
  const edit = `${APP}/${id}`;
  const upload = `/upload${edit}/bundles?uploadType=media`;
  const { versionCode } = await call('POST', upload, bundle, 'application/octet-stream');
  const release = (status) =>
    call(
      'PUT',
      `${edit}/tracks/${TRACK}`,
      JSON.stringify({ track: TRACK, releases: [{ versionCodes: [String(versionCode)], status }] }),
    );
  let status = 'completed';
  try {
    await release(status);
    await call('POST', `${edit}:validate`);
  } catch (error) {
    if (!/draft app/i.test(error.message)) throw error;
    status = 'draft';
    await release(status);
  }
  await call('POST', `${edit}:commit`);
  return { versionCode, status };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const bundle = await readFile(process.argv[2]);
  const { versionCode, status } = await sendToInternalTesting(
    bundle,
    process.env.GOOGLE_ACCESS_TOKEN,
  );
  console.log(
    status === 'draft'
      ? `Build ${versionCode} waits as a draft: finish the store listing, then roll it out in Play Console.`
      : `Build ${versionCode} is out to internal testers.`,
  );
}
