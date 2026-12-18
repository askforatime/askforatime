/**
 * The one way the Worker reaches a calendar or mail provider: `request()`, with a deadline, no
 * redirects, and failures turned into a RemoteError whose diagnostic holds only safe codes.
 */
export const iso = (t) => new Date(t).toISOString();
export const lower = (s) => String(s ?? '').toLowerCase();
export const parse = (s) => {
  const t = Date.parse(s);
  if (!Number.isFinite(t)) throw Error('Invalid provider time');
  return t;
};
// These tokens may be returned to an authenticated trial operator. Provider messages,
// URLs, account identifiers, request IDs and raw response bodies must never be included.
const safeReasons = new Set([
  'invalid_grant',
  'invalid_client',
  'invalid_request',
  'unauthorized_client',
  'invalid_scope',
  'interaction_required',
  'consent_required',
  'access_denied',
  'forbidden',
  'notFound',
  'rateLimitExceeded',
  'userRateLimitExceeded',
  'quotaExceeded',
  'accessNotConfigured',
  'insufficientPermissions',
  'InvalidAuthenticationToken',
  'Authorization_RequestDenied',
  'ErrorAccessDenied',
  'ErrorInvalidUser',
  'MailboxNotEnabledForRESTAPI',
  'BadRequest',
  'ErrorInvalidRequest',
  'Request_BadRequest',
  'invalidArgument',
  'backendError',
  'unavailable',
]);
export const providerReason = (value) => (safeReasons.has(value) ? value : 'rejected');
export class RemoteError extends Error {
  constructor(status, stage, reason) {
    super('Provider unavailable');
    this.status = status;
    this.diagnostic = [stage, status, reason].join('/');
  }
}
function stageOf(url) {
  const { hostname, pathname } = new URL(url);
  if (hostname === 'oauth2.googleapis.com') return 'google-refresh';
  if (hostname === 'login.microsoftonline.com') return 'microsoft-refresh';
  if (hostname === 'openidconnect.googleapis.com') return 'google-identity';
  if (hostname === 'graph.microsoft.com')
    return pathname.endsWith('/me') ? 'microsoft-identity' : 'microsoft-availability';
  if (hostname === 'www.googleapis.com' && pathname.endsWith('/freeBusy'))
    return 'google-availability';
  return 'provider-write';
}
const validations = new Map([
  ['Unexpected grant', 'grant-config'],
  ['Incomplete grant', 'grant-response'],
  ['Grant scope mismatch', 'scope'],
  ['Account mismatch', 'identity-mismatch'],
  ['Empty Google calendar group', 'empty-configuration'],
  ['Missing calendar', 'incomplete-calendar-response'],
  ['Incomplete availability range', 'coverage'],
  ['Invalid provider time', 'time-format'],
  ['Incomplete calendar time', 'time-format'],
  ['Invalid busy interval', 'busy-range'],
  ['Incomplete calendar pages', 'pagination'],
]);
export function availabilityError(error, provider) {
  if (error instanceof RemoteError) return error;
  return new RemoteError(
    0,
    provider + '-validation',
    validations.get(error?.message) ?? 'internal',
  );
}
function transportReason(error) {
  const message = String(error?.message ?? '').toLowerCase();
  if (['TimeoutError', 'AbortError'].includes(error?.name) || /time.?out|timed out/.test(message))
    return 'timeout';
  if (/invalid redirect|redirect mode/.test(message)) return 'unsupported-redirect';
  if (/abortsignal|abort signal|signal.+type/.test(message)) return 'unsupported-signal';
  if (
    /different request|request context|current request|io context|i\/o context|outside.*handler/.test(
      message,
    )
  )
    return 'request-context';
  if (/transaction|concurrency|input gate|output gate/.test(message)) return 'object-gate';
  if (/resource limit|cpu|subrequest|too many|exceeded.*limit/.test(message))
    return 'runtime-limit';
  if (/certificate|ssl|tls/.test(message)) return 'tls';
  if (/name resolution|dns|resolve host|enotfound/.test(message)) return 'dns';
  if (/disconnect|connection lost|connection reset|econnreset/.test(message))
    return 'connection-lost';
  if (/forbidden|not permitted|disallow|blocked/.test(message)) return 'egress-denied';
  if (/connection refused|econnrefused/.test(message)) return 'connection-refused';
  if (/cancel/.test(message)) return 'request-cancelled';
  if (/internal error/.test(message)) return 'runtime-internal';
  if (/fetch failed|network|failed to fetch/.test(message)) return 'fetch-failed';
  if (error?.name === 'TypeError') return 'unclassified-type';
  if (error?.name === 'ReferenceError') return 'unclassified-reference';
  return 'unclassified-transport';
}
export async function request(url, { method = 'GET', token, body, headers = {} } = {}) {
  const stage = stageOf(url);
  const options = { method, redirect: 'manual', headers: { ...headers } };
  if (token) options.headers.Authorization = 'Bearer ' + token;
  if (body instanceof URLSearchParams) {
    options.headers['Content-Type'] = 'application/x-www-form-urlencoded';
    options.body = body.toString();
  } else if (body !== undefined) {
    options.body = JSON.stringify(body);
    options.headers['Content-Type'] = 'application/json';
  }
  let response, deadline;
  try {
    const controller = new AbortController();
    options.signal = controller.signal;
    deadline = setTimeout(() => controller.abort(), 12000);
  } catch (error) {
    throw new RemoteError(0, stage, 'deadline-setup');
  }
  try {
    response = await fetch(url, options);
  } catch (error) {
    throw new RemoteError(0, stage, transportReason(error));
  } finally {
    clearTimeout(deadline);
  }
  if (response.status >= 300 && response.status < 400)
    throw new RemoteError(response.status, stage, 'redirect');
  if (!response.ok) {
    let error;
    try {
      error = (await response.json())?.error;
    } catch {}
    const reason = providerReason(
      typeof error === 'string' ? error : (error?.errors?.[0]?.reason ?? error?.code),
    );
    throw new RemoteError(response.status, stage, reason);
  }
  if (response.status === 204) return null;
  try {
    return await response.json();
  } catch {
    throw new RemoteError(response.status, stage, 'invalid-json');
  }
}
export function interval(start, end) {
  const a = parse(start),
    b = parse(end);
  if (a >= b) throw Error('Invalid busy interval');
  return [a, b];
}
