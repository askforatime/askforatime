/**
 * The currencies a meeting can be priced in, each with the least Stripe takes for one payment.
 * https://docs.stripe.com/currencies#minimum-and-maximum-charge-amounts
 */
const LEAST = {
  USD: 0.5,
  EUR: 0.5,
  GBP: 0.3,
  CAD: 0.5,
  AUD: 0.5,
  NZD: 0.5,
  CHF: 0.5,
  SEK: 3,
  NOK: 3,
  DKK: 2.5,
  SGD: 0.5,
  HKD: 4,
  MXN: 10,
  BRL: 0.5,
  PLN: 2,
  JPY: 50,
};
const MOST = 100000;

const money = (currency) =>
  new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency,
    trailingZeroDisplay: 'stripIfInteger',
  });
/** How many of a currency's smallest unit make one: 100 cents, but 1 yen. */
const units = (currency) => 10 ** money(currency).resolvedOptions().maximumFractionDigits;

/** What a guest pays for a meeting. `amount` is in the currency's smallest unit, as Stripe counts. */
export class Price {
  static CURRENCIES = Object.keys(LEAST);
  constructor(amount, currency) {
    this.amount = amount;
    this.currency = currency.toUpperCase();
  }
  /** Reads `"150 USD"` from an event type's settings, or nothing when it has no price. */
  static read(text) {
    if (text === undefined) return undefined;
    const [, value, currency] = /^(\d{1,7}(?:\.\d{1,2})?) ([A-Z]{3})$/.exec(text) ?? [];
    if (!Object.hasOwn(LEAST, currency ?? ''))
      throw Error('Invalid price: write it like "150 USD", in a supported currency');
    const amount = Math.round(Number(value) * units(currency));
    if (amount / units(currency) !== Number(value)) throw Error('Invalid price: too precise');
    if (Number(value) < LEAST[currency] || Number(value) > MOST * (currency === 'JPY' ? 100 : 1))
      throw Error('Invalid price: outside what one payment can take');
    return new Price(amount, currency);
  }
  /** The price a booking was made at, whatever its event type costs now. */
  static of(row) {
    return row.payment ? new Price(row.amount, row.currency) : undefined;
  }
  /** "$150", as a person reads it. */
  get text() {
    return money(this.currency).format(this.amount / units(this.currency));
  }
}

/** "24 hours", "2 days", "90 minutes": a length of notice in words. */
export function noticeText(minutes) {
  const [n, unit] =
    minutes > 1440 && minutes % 1440 === 0
      ? [minutes / 1440, 'day']
      : minutes % 60 === 0
        ? [minutes / 60, 'hour']
        : [minutes, 'minute'];
  return n + ' ' + unit + (n === 1 ? '' : 's');
}
/** When a guest gets the money back, as a sentence they read before they pay. */
export const refundTerms = (notice) =>
  notice
    ? 'Cancel at least ' + noticeText(notice) + ' before the meeting for a full refund.'
    : 'Cancel before the meeting starts for a full refund.';
