/** Words that name the owner and the meeting on pages, invitations and mail. */
export class Branding {
  constructor(env) {
    this.owner = env.OWNER_NAME || 'the organizer';
    this.title = env.MEETING_TITLE || 'Meeting with ' + this.owner;
    this.privacyUrl = env.PRIVACY_URL || '';
    /** Where a guest can get a link of their own; the hosted service sets it. */
    this.joinUrl = env.JOIN_URL || '';
    /** Whether pages and mail wear the Ask for a time brand; THEME=plain turns it off. */
    this.branded = env.THEME !== 'plain';
    this.zone = Branding.ownerZone(env.POLICY_JSON);
  }
  /** "Ivan" for Ivan Novak, for a line with little room. A service with no name keeps its words. */
  get firstName() {
    return this.owner === 'the organizer' ? this.owner : this.owner.trim().split(/\s+/)[0];
  }
  static ownerZone(policyJson) {
    try {
      const policy = JSON.parse(policyJson);
      return (
        policy.owner_zone ?? Object.values(policy.event_types ?? policy)[0].owner_zone ?? 'UTC'
      );
    } catch {
      return 'UTC';
    }
  }
}
