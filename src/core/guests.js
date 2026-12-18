const mailbox = /^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9-]+(?:\.[a-z0-9-]+)+$/i;
export function validEmail(value) {
  return value.length <= 254 && mailbox.test(value);
}
export function recipients(row) {
  return [row.guest, ...JSON.parse(row.additional ?? '[]')];
}
