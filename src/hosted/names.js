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

/** The link name a host names under the hosted domain, or '' for any other host. */
export function nameOfHost(host, domain) {
  const suffix = '.' + domain;
  if (!host.endsWith(suffix)) return '';
  const name = host.slice(0, -suffix.length);
  return normalName(name) === name ? name : '';
}
