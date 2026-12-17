import { PoppyError } from './poppy-identity.js';

const DAY = 86400000;
const KEEP_DAYS = 30;
const PAGE = 100;
const randomId = (prefix) =>
  prefix +
  btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(12))))
    .replaceAll('+', '-')
    .replaceAll('/', '_');

/**
 * Personal Agent Protocol conversations (section 8), kept in the calendar's own SQLite: each
 * conversation, its ordered events, and the request IDs already accepted, so a retry is answered
 * without acting twice. A conversation belongs to the Personal Agent's `client_id` and User ID.
 * Conversations untouched for 30 days are dropped.
 */
export class Conversations {
  constructor(sql, clock) {
    this.sql = sql;
    this.now = clock;
    for (const ddl of [
      'CREATE TABLE IF NOT EXISTS poppy_conversations(id TEXT PRIMARY KEY,client TEXT NOT NULL,sub TEXT NOT NULL,parent TEXT,direct TEXT,handoff TEXT NOT NULL,responder TEXT NOT NULL,closed INTEGER NOT NULL,context TEXT NOT NULL,seq INTEGER NOT NULL,messages INTEGER NOT NULL,touched INTEGER NOT NULL)',
      'CREATE INDEX IF NOT EXISTS poppy_conversations_touched ON poppy_conversations(touched)',
      'CREATE TABLE IF NOT EXISTS poppy_events(conversation TEXT NOT NULL,seq INTEGER NOT NULL,id TEXT NOT NULL,body TEXT NOT NULL,PRIMARY KEY(conversation,seq))',
      'CREATE INDEX IF NOT EXISTS poppy_events_id ON poppy_events(conversation,id)',
      'CREATE TABLE IF NOT EXISTS poppy_requests(client TEXT NOT NULL,sub TEXT NOT NULL,id TEXT NOT NULL,path TEXT NOT NULL,digest TEXT NOT NULL,conversation TEXT NOT NULL,status INTEGER NOT NULL,PRIMARY KEY(client,sub,id))',
    ])
      this.sql.exec(ddl);
  }
  rows(query, ...args) {
    return this.sql.exec(query, ...args).toArray();
  }
  forget() {
    const before = this.now() - KEEP_DAYS * DAY;
    for (const table of ['poppy_events', 'poppy_requests'])
      this.sql.exec(
        'DELETE FROM ' +
          table +
          ' WHERE conversation IN (SELECT id FROM poppy_conversations WHERE touched<?)',
        before,
      );
    this.sql.exec('DELETE FROM poppy_conversations WHERE touched<?', before);
  }

  /** The conversation, if it belongs to this agent and User; otherwise the one error for every case (8.2). */
  owned(id, who) {
    const row = this.rows('SELECT * FROM poppy_conversations WHERE id=?', id)[0];
    if (!row || row.client !== who.client || row.sub !== who.sub)
      throw new PoppyError(404, 'conversation_not_found');
    return row;
  }
  create(who, { parent } = {}) {
    this.forget();
    const id = randomId('cnv_');
    this.sql.exec(
      "INSERT INTO poppy_conversations VALUES(?,?,?,?,NULL,'none','agent',0,'{}',0,0,?)",
      id,
      who.client,
      who.sub,
      parent ?? null,
      this.now(),
    );
    return this.rows('SELECT * FROM poppy_conversations WHERE id=?', id)[0];
  }

  /** A request ID seen before (8.3): the earlier answer, or `request_id_conflict`. */
  earlier(who, id, path, digest) {
    const row = this.rows(
      'SELECT * FROM poppy_requests WHERE client=? AND sub=? AND id=?',
      who.client,
      who.sub,
      id,
    )[0];
    if (!row) return undefined;
    if (row.path !== path || row.digest !== digest)
      throw new PoppyError(409, 'request_id_conflict');
    return row;
  }
  remember(who, id, path, digest, conversation, status) {
    this.sql.exec(
      'INSERT INTO poppy_requests VALUES(?,?,?,?,?,?,?)',
      who.client,
      who.sub,
      id,
      path,
      digest,
      conversation,
      status,
    );
  }

  /** Appends an event and returns it. `fields` are the event's own fields beside id, type and time. */
  add(conversation, type, fields) {
    const row = this.rows(
        'UPDATE poppy_conversations SET seq=seq+1,touched=? WHERE id=? RETURNING seq',
        this.now(),
        conversation,
      )[0],
      event = {
        id: randomId('evt_'),
        type,
        created_at: new Date(this.now()).toISOString(),
        ...fields,
      };
    this.sql.exec(
      'INSERT INTO poppy_events VALUES(?,?,?,?)',
      conversation,
      row.seq,
      event.id,
      JSON.stringify(event),
    );
    return event;
  }
  message(conversation, message) {
    const id = message.id ?? randomId('msg_');
    return this.add(conversation, 'message', { message: { ...message, id } });
  }
  /** Sets handoff, responder or closed and records the `state` event 8.7 asks for. */
  state(conversation, changes) {
    const row = this.rows('SELECT * FROM poppy_conversations WHERE id=?', conversation)[0],
      next = {
        handoff: changes.handoff ?? row.handoff,
        responder: changes.responder ?? row.responder,
        closed: changes.closed ?? !!row.closed,
      };
    this.sql.exec(
      'UPDATE poppy_conversations SET handoff=?,responder=?,closed=? WHERE id=?',
      next.handoff,
      next.responder,
      next.closed ? 1 : 0,
      conversation,
    );
    return this.add(conversation, 'state', next);
  }
  update(conversation, column, value) {
    if (!['context', 'direct', 'messages'].includes(column)) throw Error('Unknown column');
    this.sql.exec(
      'UPDATE poppy_conversations SET ' + column + '=? WHERE id=?',
      value,
      conversation,
    );
  }

  /** A read of events after `cursor` (8.5), with the state fields every read carries. */
  read(id, cursor) {
    const row = this.rows('SELECT * FROM poppy_conversations WHERE id=?', id)[0];
    let after = 0;
    if (cursor !== undefined) {
      const at = this.rows(
        'SELECT seq FROM poppy_events WHERE conversation=? AND id=?',
        id,
        cursor,
      )[0];
      if (!at) throw new PoppyError(400, 'invalid_cursor');
      after = at.seq;
    }
    const events = this.rows(
      'SELECT body FROM poppy_events WHERE conversation=? AND seq>? ORDER BY seq LIMIT ?',
      id,
      after,
      PAGE + 1,
    ).map((r) => JSON.parse(r.body));
    const more = events.length > PAGE;
    if (more) events.pop();
    return {
      conversation_id: id,
      events,
      cursor: events.length ? events.at(-1).id : (cursor ?? null),
      has_more: more,
      working: false,
      handoff: row.handoff,
      responder: row.responder,
      closed: !!row.closed,
    };
  }
}
