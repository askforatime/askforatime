/**
 * Link names: the `sam` in sam.askforatime.com. Lowercase letters, digits and single hyphens,
 * 3 to 30 characters, starting with a letter. Names a person might mistake for the service
 * itself, or that the service needs, are reserved.
 */
const NAME = /^[a-z](?:[a-z0-9]|-(?=[a-z0-9])){2,29}$/;
const RESERVED = new Set(
  (
    'about account accounts admin api app apps assets auth billing blog book booking bookings ' +
    'calendar cdn console dashboard dev docs ftp guide guides help hosted imap login logout mail ' +
    'manage mcp me my news owner pay payments pop privacy root security settings signin signup ' +
    'smtp stage staging static status support system team teams terms test tim www a2a ' +
    'askforatime ask-for-a-time google stripe slack'
  ).split(' '),
);

/** A name typed by a person, trimmed and lowercased, or '' when it cannot be a link name. */
export function normalName(value) {
  const name = String(value ?? '')
    .trim()
    .toLowerCase();
  return NAME.test(name) && !RESERVED.has(name) ? name : '';
}

/**
 * The link a caller means by `sam`, `sam.askforatime.com` or a pasted address on it, as
 * `{ name }`, or `{ elsewhere }` with the host of a link that is not on the hosted domain.
 * Nothing is fetched: this only reads the text.
 */
export function linkNamed(value, domain) {
  const text = String(value ?? '').trim();
  if (/^[a-z0-9-]*$/i.test(text)) return { name: normalName(text) };
  if (text.includes('@')) return { name: '' };
  let url;
  try {
    url = new URL(/^https?:\/\//i.test(text) ? text : 'https://' + text);
  } catch {
    return { name: '' };
  }
  if (url.hostname === domain || url.hostname.endsWith('.' + domain))
    return { name: nameOfHost(url.hostname, domain) };
  return url.hostname.includes('.') ? { elsewhere: url.host } : { name: '' };
}

/** The link name a host names under the hosted domain, or '' for any other host. */
export function nameOfHost(host, domain) {
  const suffix = '.' + domain;
  if (!host.endsWith(suffix)) return '';
  const name = host.slice(0, -suffix.length);
  return normalName(name) === name ? name : '';
}
