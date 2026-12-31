/**
 * What an operation answers with, as JSON Schema. `object(always, sometimes)` lists the fields that
 * are there every time, then the ones that may be missing. Nothing forbids extra fields, so an
 * answer can grow without breaking a client that checks it.
 */
const is =
  (schema) =>
  (description, more = {}) => ({ ...schema, ...(description && { description }), ...more });

export const Shape = Object.freeze({
  text: is({ type: 'string' }),
  number: is({ type: 'integer' }),
  time: is({ type: 'string', format: 'date-time' }),
  date: is({ type: 'string', format: 'date' }),
  link: is({ type: 'string', format: 'uri' }),
  list: (items, description) => ({
    type: 'array',
    items,
    ...(description && { description }),
  }),
  object: (always, sometimes = {}) => ({
    type: 'object',
    properties: { ...always, ...sometimes },
    required: Object.keys(always),
  }),
});
