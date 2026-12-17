/**
 * A refusal whose message is safe to show the caller. Anything else that is thrown is a
 * fault: surfaces report it without detail.
 */
export class Refusal extends Error {
  constructor(status, message, fields) {
    super(message);
    this.status = status;
    this.fields = fields;
  }
  get code() {
    return (
      {
        400: 'invalid',
        401: 'unauthenticated',
        403: 'forbidden',
        404: 'not_found',
        409: 'conflict',
        422: 'invalid',
        429: 'rate_limited',
      }[this.status] ?? 'refused'
    );
  }
}
export function refuseUnless(value, status, message) {
  if (!value) throw new Refusal(status, message);
}
