/** Words that name the owner and the meeting on pages, invitations and mail. */
export class Branding {
  constructor(env) {
    this.owner = env.OWNER_NAME || 'the organizer';
    this.title = env.MEETING_TITLE || 'Meeting with ' + this.owner;
    this.privacyUrl = env.PRIVACY_URL || '';
    /** Whether pages and mail wear the Ask for a time brand; THEME=plain turns it off. */
    this.branded = env.THEME !== 'plain';
    this.zone = Branding.ownerZone(env.POLICY_JSON);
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
