import { bytes, url64 } from '../crypto.js';
import { request } from './remote.js';

const SEND = 'https://gmail.googleapis.com/gmail/v1/users/me/messages/send';

/** Sends one whole message (mail.js composes it) from the account the token is for. */
export async function sendThroughGmail(token, content) {
  const result = await request(SEND, {
    method: 'POST',
    token,
    body: { raw: url64(bytes(content)) },
  });
  if (!result.id) throw Error('Missing email receipt');
  return result.id;
}

/**
 * Whether Gmail would take a message, without sending one: an empty message is turned down as
 * malformed (400) only once the Gmail API is on and the permission is there. Throws otherwise.
 */
export async function checkGmail(token) {
  try {
    await request(SEND, { method: 'POST', token, body: {} });
  } catch (error) {
    if (error.status !== 400) throw error;
  }
}
