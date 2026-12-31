/**
 * The hosted service's one shared index: which owner holds each link name, each Google
 * account and each Stripe customer. It holds ids only; everything else about an owner lives in
 * that owner's own object. One instance, so a name is claimed in one place and never twice.
 */
export class Directory {
  constructor(sql) {
    this.sql = sql;
    sql.exec('CREATE TABLE IF NOT EXISTS names(name TEXT PRIMARY KEY, owner TEXT NOT NULL UNIQUE)');
    sql.exec('CREATE TABLE IF NOT EXISTS subjects(subject TEXT PRIMARY KEY, owner TEXT NOT NULL)');
    sql.exec(
      'CREATE TABLE IF NOT EXISTS customers(customer TEXT PRIMARY KEY, owner TEXT NOT NULL)',
    );
  }
  one(query, ...args) {
    return this.sql.exec(query, ...args).toArray()[0];
  }
  /** How many owners hold a link. */
  owners() {
    return this.one('SELECT COUNT(*) AS n FROM names').n;
  }
  ownerOfName(name) {
    return this.one('SELECT owner FROM names WHERE name=?', name)?.owner ?? null;
  }
  nameOfOwner(owner) {
    return this.one('SELECT name FROM names WHERE owner=?', owner)?.name ?? null;
  }
  ownerOfSubject(subject) {
    return this.one('SELECT owner FROM subjects WHERE subject=?', subject)?.owner ?? null;
  }
  ownerOfCustomer(customer) {
    return this.one('SELECT owner FROM customers WHERE customer=?', customer)?.owner ?? null;
  }
  /**
   * Gives `owner` the name, replacing any name it held, unless another owner holds it. The
   * check and the write happen with nothing awaited between them.
   */
  claim(name, owner) {
    const holder = this.ownerOfName(name);
    if (holder && holder !== owner) return false;
    this.sql.exec('DELETE FROM names WHERE owner=?', owner);
    this.sql.exec('INSERT INTO names(name, owner) VALUES(?, ?)', name, owner);
    return true;
  }
  /** Ties a Google account to an owner. An account already tied to another owner stays put. */
  register(subject, owner) {
    const holder = this.ownerOfSubject(subject);
    if (holder && holder !== owner) return false;
    this.sql.exec('INSERT OR IGNORE INTO subjects(subject, owner) VALUES(?, ?)', subject, owner);
    return true;
  }
  linkCustomer(customer, owner) {
    this.sql.exec(
      'INSERT OR REPLACE INTO customers(customer, owner) VALUES(?, ?)',
      customer,
      owner,
    );
  }
  /** Removes every trace of an owner, when they delete their account. */
  forget(owner) {
    for (const table of ['names', 'subjects', 'customers'])
      this.sql.exec('DELETE FROM ' + table + ' WHERE owner=?', owner);
  }
}
