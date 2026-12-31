import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { Branding } from '../src/core/branding.js';
import { composeMessage, drawMail } from '../src/core/providers/mail.js';
import { ResendMail } from '../src/core/providers/resend.js';
import { SCENES } from '../src/mail/scenes.js';
import { fixture, guest, monday, origin } from './support.js';

const KINDS = ['confirm', 'confirmed', 'rescheduled', 'cancelled', 'reminder'];
const manage = origin + '/manage/private';
const row = {
  id: 'c'.repeat(32),
  revision: 1,
  guest,
  start: monday,
  minutes: 30,
  meet: 'https://meet.google.com/abc-defg-hij',
  guest_zone: 'America/New_York',
  agent: '',
  discussion: 'Buy my <b>watches</b>',
  expires: monday - 60 * 60000,
};
const event = { iCalUID: 'uid-1', updated: new Date(monday).toISOString() };
const tim = new Branding({ OWNER_NAME: 'Sam', PRIVACY_URL: 'https://example.test/privacy' });
const plain = new Branding({ OWNER_NAME: 'Sam', THEME: 'plain' });

/** The decoded body of one part of a raw message. */
const decoded = (message, type) =>
  Buffer.from(
    message.match(
      new RegExp(
        'Content-Type: ' + type + '; charset=UTF-8\\r\\n(?:.+\\r\\n)*\\r\\n([\\s\\S]*?)\\r\\n--',
      ),
    )[1],
    'base64',
  ).toString();

test('every email has Tim, the time in the guest’s zone and its next step, as HTML and as text', () => {
  const next = {
    confirm: ['Review and confirm', manage],
    confirmed: ['Join Google Meet', row.meet],
    rescheduled: ['Join Google Meet', row.meet],
    cancelled: ['Find another time', origin + '/'],
    reminder: ['Join Google Meet', row.meet],
  };
  for (const kind of KINDS) {
    const { subject, html, text } = drawMail(row, kind, manage, tim);
    assert.match(subject, /: Meeting with Sam on Mon, Dec 14 at 7:00 AM EST$/, kind);
    assert.ok(html.includes(origin + '/mail/' + kind + '.gif'), kind);
    assert.ok(html.includes('alt="' + SCENES[kind].say + '"'), kind);
    const [label, href] = next[kind];
    assert.ok(html.includes('href="' + href + '"'), kind);
    assert.ok(text.includes(label + ':\n' + href), kind);
    for (const version of [html, text]) {
      assert.match(version, /7:00 AM – 7:30 AM/, kind);
      assert.match(version, /Monday, December 14, 2026/, kind);
      assert.match(version, /Eastern Time/, kind);
      assert.match(version, /https:\/\/example\.test\/privacy/, kind);
    }
    // Gmail hides the end of a message over 102 KB.
    assert.ok(html.length < 50000, kind);
  }
});

test('every hosted email offers a link of your own, and a self-hosted one does not', () => {
  const settings = { OWNER_NAME: 'Sam', JOIN_URL: 'https://askforatime.test/' };
  for (const kind of KINDS) {
    const { html, text } = drawMail(row, kind, manage, new Branding(settings));
    assert.match(html, /href="https:\/\/askforatime\.test\/"[^>]*>Get your own link</, kind);
    assert.match(text, /Get your own link: https:\/\/askforatime\.test\//, kind);
    for (const brand of [tim, new Branding({ ...settings, THEME: 'plain' })]) {
      const without = drawMail(row, kind, manage, brand);
      assert.doesNotMatch(without.html + without.text, /Get your own link/, kind);
    }
  }
});

test('a guest can reach the manage page from every email about a live booking', () => {
  for (const kind of ['confirm', 'confirmed', 'rescheduled', 'reminder'])
    for (const brand of [tim, plain]) {
      const { html, text } = drawMail(row, kind, manage, brand);
      assert.ok(html.includes('href="' + manage + '"'), kind);
      assert.ok(text.includes(manage), kind);
    }
});

test('the hold email says who asked, escaped, and until when, and never quotes a note', () => {
  const { html, text } = drawMail({ ...row, agent: '<i>Bot</i>' }, 'confirm', manage, tim);
  assert.match(html, /An assistant \(&lt;i&gt;Bot&lt;\/i&gt;\) asked for this time/);
  assert.match(text, /holding it until Monday at 6:00 AM/);
  for (const kind of KINDS)
    for (const version of Object.values(drawMail(row, kind, manage, tim)))
      assert.doesNotMatch(version, /watches/);
});

test('THEME=plain mail is laid out too, without the Ask for a time brand', () => {
  for (const kind of KINDS) {
    const { html, text } = drawMail(row, kind, manage, plain);
    assert.match(html, /Georgia/);
    for (const version of [html, text])
      assert.doesNotMatch(version, /ask for a time|\/mail\/|Baloo|I’m|I’ve|I can/i, kind);
  }
});

test('a Gmail message offers plain text first, then HTML, beside the invitation', () => {
  const options = { brand: tim, destination: 'sam@example.test' };
  const booked = composeMessage(row, 'confirmed', event, manage, options);
  assert.match(
    booked,
    /multipart\/mixed[\s\S]*multipart\/alternative[\s\S]*text\/plain[\s\S]*text\/html[\s\S]*text\/calendar/,
  );
  assert.match(decoded(booked, 'text/plain'), /^You’re booked!/);
  assert.match(decoded(booked, 'text/html'), /^<!doctype html>/);
  const reminder = composeMessage(row, 'reminder', event, manage, options);
  assert.match(reminder, /Content-Type: multipart\/alternative/);
  assert.doesNotMatch(reminder, /multipart\/mixed|text\/calendar/);
  assert.match(decoded(reminder, 'text/html'), /reminder\.gif/);
});

test('names outside ASCII, or with a comma, survive the message headers', () => {
  const brand = new Branding({ OWNER_NAME: 'Zoë Núñez, PhD' });
  const message = composeMessage(row, 'reminder', event, manage, {
    brand,
    destination: 'zoe@example.test',
  });
  const subject = message.match(/^Subject: ((?:.+\r\n )*.+)\r\n/m)[1];
  assert.match(subject, /^[\x20-\x7e\r\n]+$/);
  assert.ok(subject.split('\r\n ').every((word) => word.length <= 75));
  const words = [...subject.matchAll(/=\?UTF-8\?B\?(.+?)\?=/g)];
  assert.match(
    words.map((w) => Buffer.from(w[1], 'base64').toString()).join(''),
    /^Reminder: Meeting with Zoë Núñez, PhD on Mon/,
  );
  const mail = new ResendMail({
    apiKey: 're',
    from: 'tim@askforatime.test',
    brand,
    destination: 'zoe@example.test',
  });
  assert.equal(
    mail.message(row, 'reminder', null, manage).from,
    '"Zoë Núñez, PhD via Ask for a time" <tim@askforatime.test>',
  );
});

test('the pictures and fonts in mail are served to any mail client, from the Worker', async () => {
  const f = fixture({ env: { OWNER_NAME: 'Sam' } });
  const get = (path) => f.app.fetch(new Request(origin + path));
  const files = readdirSync(new URL('../assets/mail/', import.meta.url));
  assert.deepEqual(
    files.sort(),
    Object.keys(SCENES)
      .flatMap((k) => [k + '.gif', k + '.png'])
      .sort(),
  );
  for (const file of files) {
    const response = await get('/mail/' + file);
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('Content-Type'), 'image/' + file.split('.')[1]);
    assert.deepEqual(
      Buffer.from(await response.arrayBuffer()),
      readFileSync(new URL('../assets/mail/' + file, import.meta.url)),
    );
  }
  assert.equal((await get('/mail/nope.gif')).status, 404);
  assert.equal((await get('/fonts/nunito.woff2')).headers.get('Access-Control-Allow-Origin'), '*');
  // Image proxies share addresses, so loading a picture never counts toward the throttle.
  for (let i = 0; i < 200; i++) assert.equal((await get('/mail/confirm.png')).status, 200);
  assert.equal((await get('/30min')).status, 200);
});
