/** Words that name the owner and the meeting on pages, invitations and mail. */
export class Branding {
  constructor(env) {
    this.owner = env.OWNER_NAME || 'the organizer';
    this.title = env.MEETING_TITLE || 'Meeting with ' + this.owner;
    this.privacyUrl = env.PRIVACY_URL || '';
    this.zone = Branding.ownerZone(env.POLICY_JSON);
  }
  get titleInSentence() {
    return this.title[0].toLowerCase() + this.title.slice(1);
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
