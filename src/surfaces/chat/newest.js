/**
 * Keeps one picker live when an assistant lists the same meeting's times more than once. Claude
 * leaves every page it showed in the chat, all on one origin, so they can tell each other when
 * their times were listed. A chat app that keeps them apart shows them all, which still works.
 */
export class Newest {
  /** @param older called once, when a newer list of the same times is in the chat. */
  constructor(older) {
    this.older = older;
  }
  /** @param about what the times are for. @param listed when, by the server's clock. */
  join(about, listed) {
    if (this.channel || !Number.isFinite(listed)) return;
    try {
      this.channel = new BroadcastChannel('askforatime-picker');
    } catch {
      return;
    }
    this.channel.onmessage = ({ data }) => {
      if (data?.about !== about) return;
      if (data.listed > listed) {
        this.channel.close();
        this.older();
      } else if (data.listed < listed) this.channel.postMessage({ about, listed });
    };
    this.channel.postMessage({ about, listed });
  }
}
