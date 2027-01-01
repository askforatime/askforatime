import { DurableObject } from 'cloudflare:workers';
import { Branding } from '../core/branding.js';
import { mailArt } from '../mail/art.js';
import { Pages } from '../surfaces/pages.js';
import { previewArt } from '../surfaces/previews.js';
import { Console } from './console.js';
import { AppCodes } from './devices.js';
import { Directory } from './directory.js';
import { GoogleSignIn } from './google.js';
import { RequestLimits, sendCeilingNotice } from './limits.js';
import { MicrosoftConsent } from './microsoft.js';
import { nameOfHost } from './names.js';
import { HostedOwner } from './owner.js';
import { Payouts } from './payouts.js';
import { Sessions } from './session.js';
import { SHARED_NAME, SharedMcp } from './shared-mcp.js';
import { Billing } from './stripe.js';

/**
 * The hosted Ask for a time: the account pages at APP_HOST (my.askforatime.com) and every
 * owner's link at <name>.HOSTED_DOMAIN. Each owner is one Durable Object running the same
 * BookingApp a self-hosted copy runs; one Directory object maps names and accounts to owners.
 * Assistants reach any of those links at one address, mcp.HOSTED_DOMAIN.
 * Deployed apart from book.ivannovak.com and the site, with deploy/hosted/wrangler.jsonc.
 */
export class OwnerCalendar extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.owner = new HostedOwner(ctx.storage, env, { defer: (work) => ctx.waitUntil(work) });
  }
  fetch(request) {
    return this.owner.fetch(request);
  }
  alarm() {
    return this.owner.alarm();
  }
  ask(name, input) {
    return this.owner.ask(name, input);
  }
  describe() {
    return this.owner.describe();
  }
  signIn(details) {
    return this.owner.signIn(details);
  }
  update(changes) {
    this.owner.update(changes);
  }
  billing(state) {
    this.owner.billing(state);
  }
  newKey() {
    this.owner.newKey();
  }
  addDevice(id, name) {
    return this.owner.addDevice(id, name);
  }
  async deviceOf(key) {
    return this.owner.deviceOf(key);
  }
  removeDevice(id) {
    this.owner.removeDevice(id);
  }
  calendars() {
    return this.owner.calendars();
  }
  connectedSubjects() {
    return this.owner.connectedSubjects();
  }
  // Not named `connect`: on a Durable Object stub that opens a socket instead of calling this.
  connectCalendar(kind, details) {
    return this.owner.connectCalendar(kind, details);
  }
  chooseCalendars(id, paths) {
    this.owner.chooseCalendars(id, paths);
  }
  disconnect(id, calendar) {
    return this.owner.disconnect(id, calendar);
  }
  settlePayments() {
    return this.owner.settlePayments();
  }
  erase(keep) {
    return this.owner.erase(keep);
  }
}

export class OwnerDirectory extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.directory = new Directory(ctx.storage.sql);
    this.limits = new RequestLimits(ctx.storage.sql);
  }
  owners() {
    return this.directory.owners();
  }
  ownerOfName(name) {
    return this.directory.ownerOfName(name);
  }
  ownerOfSubject(subject) {
    return this.directory.ownerOfSubject(subject);
  }
  ownerOfCustomer(customer) {
    return this.directory.ownerOfCustomer(customer);
  }
  claim(name, owner) {
    return this.directory.claim(name, owner);
  }
  register(subject, owner) {
    return this.directory.register(subject, owner);
  }
  linkCustomer(customer, owner) {
    this.directory.linkCustomer(customer, owner);
  }
  forget(owner) {
    this.directory.forget(owner);
  }
  takeRequest(guest) {
    return this.limits.take(guest);
  }
  returnRequest(ticket) {
    this.limits.giveBack(ticket);
  }
}

function parts(env) {
  const origin = 'https://' + env.APP_HOST;
  const directory = env.DIRECTORY.get(env.DIRECTORY.idFromName('directory'));
  const owner = (id) => env.OWNERS.get(env.OWNERS.idFromName(id));
  return { origin, directory, owner };
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    // www belongs to the website. The wildcard route can still catch it, so send it home.
    if (url.hostname === 'www.' + env.HOSTED_DOMAIN)
      return Response.redirect('https://' + env.HOSTED_DOMAIN + url.pathname + url.search, 301);
    // Mail and chats outlive a paused or deleted link, so their pictures don't ask the owner.
    const art =
      request.method === 'GET' && url.protocol === 'https:' && (mailArt(url) || previewArt(url));
    if (art) return art;
    const { origin, directory, owner } = parts(env);
    if (url.protocol === 'https:' && url.hostname === env.APP_HOST)
      return new Console({
        origin,
        linkDomain: env.HOSTED_DOMAIN,
        places: env.OWNER_PLACES,
        directory,
        owner,
        sessions: new Sessions(env.HOSTED_KEY),
        codes: new AppCodes(env.HOSTED_KEY),
        google: new GoogleSignIn({
          clientId: env.GOOGLE_CLIENT_ID,
          clientSecret: env.GOOGLE_CLIENT_SECRET,
          redirect: origin + '/auth/google',
        }),
        microsoft:
          env.MICROSOFT_CLIENT_ID &&
          env.MICROSOFT_CLIENT_SECRET &&
          new MicrosoftConsent({
            clientId: env.MICROSOFT_CLIENT_ID,
            clientSecret: env.MICROSOFT_CLIENT_SECRET,
            redirect: origin + '/auth/microsoft',
          }),
        billing: new Billing({
          secretKey: env.STRIPE_SECRET_KEY,
          webhookSecret: env.STRIPE_WEBHOOK_SECRET,
          yearlyPrice: env.STRIPE_PRICE_YEARLY,
          monthlyPrice: env.STRIPE_PRICE_MONTHLY,
          trialPrice: env.STRIPE_PRICE_TRIAL,
          trialDays: env.TRIAL_DAYS,
          managedPayments: env.STRIPE_MANAGED_PAYMENTS,
          origin,
        }),
        payouts: env.STRIPE_CONNECT_KEY && new Payouts({ key: env.STRIPE_CONNECT_KEY, origin }),
      }).fetch(request);
    if (url.protocol === 'https:' && url.hostname === SHARED_NAME + '.' + env.HOSTED_DOMAIN)
      return new SharedMcp({
        env,
        directory,
        owner,
        limits: {
          take: (guest) => directory.takeRequest(guest),
          giveBack: (ticket) => directory.returnRequest(ticket),
        },
        alert: () => sendCeilingNotice(env),
        defer: (work) => ctx.waitUntil(work),
      }).fetch(request, url);
    const name = url.protocol === 'https:' ? nameOfHost(url.hostname, env.HOSTED_DOMAIN) : '';
    const id = name && (await directory.ownerOfName(name));
    if (id) return owner(id).fetch(request);
    return new Pages(new Branding({ OWNER_NAME: 'Ask for a time' })).page('No link here', '', 404, {
      mood: 'gone',
      say: 'There’s no link at this address.',
    });
  },
};
