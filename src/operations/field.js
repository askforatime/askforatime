import { validEmail } from '../core/guests.js';

const WITH_OFFSET = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})$/;

/** One declared input of an operation: its type, its limits and how every surface describes it. */
export class Field {
  constructor(name, type) {
    this.name = name;
    this.type = type;
    this.isRequired = false;
    this.limit = undefined;
    this.floor = undefined;
    this.help = '';
    this.complaint = undefined;
  }
  static text(name) {
    return new Field(name, 'text');
  }
  static integer(name) {
    return new Field(name, 'integer');
  }
  /** A point in time: ISO 8601 with an offset. Stored as epoch milliseconds. */
  static instant(name) {
    return new Field(name, 'instant');
  }
  /** Several points in time, each read as `instant`. */
  static instants(name) {
    return new Field(name, 'instants');
  }
  static email(name) {
    return new Field(name, 'email');
  }
  static emails(name) {
    return new Field(name, 'emails');
  }
  /** A booking named by its manage token. The runner loads it before any other field is read. */
  static booking(name = 'booking') {
    return new Field(name, 'booking');
  }
  required() {
    this.isRequired = true;
    return this;
  }
  max(limit) {
    this.limit = limit;
    return this;
  }
  min(floor) {
    this.floor = floor;
    return this;
  }
  describe(help) {
    this.help = help;
    return this;
  }
  /** The message a caller reads when the value is refused. */
  says(complaint) {
    this.complaint = complaint;
    return this;
  }
  get isRecord() {
    return this.type === 'booking';
  }
  /** Turns a raw value into the declared type, or throws the reason as a string. */
  read(raw) {
    if (raw === undefined || raw === null || raw === '') return undefined;
    switch (this.type) {
      case 'text': {
        if (typeof raw !== 'string') throw 'must be text';
        const text = raw.trim();
        if (this.limit && text.length > this.limit) throw 'is too long';
        return text || undefined;
      }
      case 'integer': {
        const n = typeof raw === 'string' && /^-?\d+$/.test(raw) ? Number(raw) : raw;
        if (!Number.isSafeInteger(n)) throw 'must be a whole number';
        if (
          (this.floor !== undefined && n < this.floor) ||
          (this.limit !== undefined && n > this.limit)
        )
          throw 'is out of range';
        return n;
      }
      case 'instant': {
        if (Number.isSafeInteger(raw)) return raw;
        if (typeof raw === 'string' && /^\d{1,16}$/.test(raw)) return Number(raw);
        if (typeof raw !== 'string' || !WITH_OFFSET.test(raw) || !Number.isFinite(Date.parse(raw)))
          throw 'must be an ISO 8601 time with an offset, such as 2030-01-15T16:00:00Z';
        return Date.parse(raw);
      }
      case 'instants': {
        const list = (Array.isArray(raw) ? raw : String(raw).split(','))
          .map((s) => (typeof s === 'string' ? s.trim() : s))
          .filter((s) => s !== '');
        if (this.limit && list.length > this.limit) throw 'has too many times';
        const one = Field.instant(this.name);
        return [...new Set(list.map((s) => one.read(s)))].sort((a, b) => a - b);
      }
      case 'email': {
        const address = typeof raw === 'string' ? raw.trim().toLowerCase() : '';
        if (!validEmail(address)) throw 'must be an email address';
        return address;
      }
      case 'emails': {
        const list = (Array.isArray(raw) ? raw : String(raw).split(','))
          .map((s) => (typeof s === 'string' ? s.trim().toLowerCase() : ''))
          .filter(Boolean);
        if (this.limit && list.length > this.limit) throw 'has too many addresses';
        if (!list.every(validEmail)) throw 'must hold email addresses';
        return [...new Set(list)];
      }
      default:
        if (typeof raw !== 'string' || raw.length > 200) throw 'is not a booking';
        return raw;
    }
  }
  schema() {
    const about = this.help ? { description: this.help } : {};
    switch (this.type) {
      case 'integer':
        return {
          type: 'integer',
          ...about,
          ...(this.floor !== undefined && { minimum: this.floor }),
          ...(this.limit !== undefined && { maximum: this.limit }),
        };
      case 'instant':
        return { type: 'string', format: 'date-time', ...about };
      case 'email':
        return { type: 'string', format: 'email', ...about };
      case 'instants':
        return {
          type: 'array',
          items: { type: 'string', format: 'date-time' },
          ...(this.limit && { maxItems: this.limit }),
          ...about,
        };
      case 'emails':
        return {
          type: 'array',
          items: { type: 'string', format: 'email' },
          ...(this.limit && { maxItems: this.limit }),
          ...about,
        };
      default:
        return {
          type: 'string',
          ...about,
          ...(this.limit && this.type === 'text' && { maxLength: this.limit }),
        };
    }
  }
}
