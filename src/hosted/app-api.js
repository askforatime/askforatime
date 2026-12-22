import { Refusal, refuseUnless } from '../core/refusal.js';
import { json, readJson, refusalJson } from '../surfaces/json.js';
import { parseDeviceKey } from './devices.js';
import { checkSettings } from './owner.js';

const LIVE = new Set(['trialing', 'active', 'past_due']);

/**
 * What the phone apps call on the account host (my.askforatime.com), as JSON. A phone signs in
 * once through the account pages (`/app/signin`, see Console), trades its one-time code here for
 * a device key, and sends that key as `Authorization: Bearer` from then on: here for the owner's
 * account and settings, and at their link (`<name>.askforatime.com/api/v1/`) for bookings.
 *
 * These are the account page's own actions, read and written as JSON, so the web and the
 * phone change the same record and can never disagree about an owner's hours.
 */
export class AppApi {
  static PREFIX = '/app/';
  constructor({ directory, owner, codes, link }) {
    this.directory = directory;
    this.owner = owner;
    this.codes = codes;
    this.link = link;
  }
  async fetch(request, url) {
    try {
      const route = request.method + ' ' + url.pathname.slice(AppApi.PREFIX.length);
      if (route === 'POST token') return await this.token(await readJson(request));
      const { id, device } = await this.signedIn(request);
      switch (route) {
        case 'GET me':
          return json(await this.me(id, device));
        case 'POST settings':
          return json(await this.settings(id, device, await readJson(request)));
        case 'POST pause':
          return json(await this.pause(id, device, await readJson(request)));
        case 'POST signout':
          return json(await this.signOut(id, device, await readJson(request)));
      }
      throw new Refusal(404, 'Unknown call.');
    } catch (error) {
      return refusalJson(error);
    }
  }
  /** Trades a sign-in code and its verifier for a device key. Works once per code. */
  async token({ code, verifier } = {}) {
    const claim = await this.codes.redeem(code, verifier);
    refuseUnless(claim, 401, 'That sign-in expired. Please sign in again.');
    refuseUnless(await this.owner(claim.owner).describe(), 401, 'That account no longer exists.');
    const key = await this.owner(claim.owner).addDevice(claim.device, claim.name);
    refuseUnless(key, 409, 'That sign-in was already used. Please sign in again.');
    return json({
      device_key: key,
      device_id: claim.device,
      ...(await this.me(claim.owner, null)),
    });
  }
  async signedIn(request) {
    const key = /^Bearer (\S+)$/.exec(request.headers.get('Authorization') ?? '')?.[1];
    const parsed = parseDeviceKey(key);
    const device = parsed && (await this.owner(parsed.owner).deviceOf(key));
    refuseUnless(device, 401, 'Please sign in again.');
    return { id: parsed.owner, device };
  }
  /** The owner's account as the app shows it. Never includes the owner key or Google's grant. */
  async me(id, device) {
    const record = await this.owner(id).describe();
    refuseUnless(record, 401, 'Please sign in again.');
    const { billing } = record;
    return {
      name: record.name,
      link: this.link(record.name),
      display_name: record.displayName,
      email: record.email,
      settings: record.settings,
      paused: record.paused,
      taking_bookings: !record.paused && LIVE.has(billing.status),
      plan: {
        status: billing.status,
        ...(billing.renews && { renews: new Date(billing.renews * 1000).toISOString() }),
        ...(billing.ends && { ends: new Date(billing.ends * 1000).toISOString() }),
      },
      devices: (record.devices ?? []).map((d) => ({
        id: d.id,
        name: d.name,
        created: new Date(d.created).toISOString(),
        ...(device && { this_device: d.id === device.id }),
      })),
    };
  }
  async settings(id, device, input) {
    const settings = checkSettings(input ?? {});
    const displayName = String(input?.display_name ?? '')
      .trim()
      .slice(0, 80);
    if (!settings)
      throw new Refusal(
        422,
        'Pick a real time zone, at least one day and one length, and end the day after it starts.',
      );
    await this.owner(id).update({
      settings,
      ...(displayName && { displayName }),
    });
    return this.me(id, device);
  }
  async pause(id, device, input) {
    refuseUnless(typeof input?.paused === 'boolean', 422, 'Send paused as true or false.');
    await this.owner(id).update({ paused: input.paused });
    return this.me(id, device);
  }
  /** Signs out this device, or another of the owner's devices by its id. */
  async signOut(id, device, input) {
    await this.owner(id).removeDevice(input?.device_id ?? device.id);
    return { signed_out: input?.device_id ?? device.id };
  }
}
