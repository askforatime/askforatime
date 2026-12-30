/**
 * The page's side of MCP Apps (2026-01-26): JSON-RPC over postMessage with the chat app that
 * shows it. It knows nothing about bookings. Written here because it is this small, and the page
 * must carry everything it runs.
 */
const PROTOCOL = '2026-01-26';

export class Bridge {
  /** @param on what to do with `input`, `result`, `cancelled` and `context` from the chat app. */
  constructor({ name, version, on }) {
    this.info = { name, version };
    this.on = on;
    this.waiting = new Map();
    this.sent = 0;
    this.host = {};
    this.context = {};
  }
  async connect() {
    addEventListener('message', (event) => {
      if (event.source === window.parent) this.receive(event.data);
    });
    const { hostCapabilities = {}, hostContext = {} } = await this.request('ui/initialize', {
      appInfo: this.info,
      appCapabilities: { availableDisplayModes: ['inline'] },
      protocolVersion: PROTOCOL,
    });
    this.host = hostCapabilities;
    this.changed(hostContext);
    this.notify('ui/notifications/initialized', {});
  }
  changed(context) {
    this.context = { ...this.context, ...context };
    this.on.context(this.context);
  }
  post(message) {
    window.parent.postMessage({ jsonrpc: '2.0', ...message }, '*');
  }
  notify(method, params) {
    this.post({ method, params });
  }
  request(method, params) {
    const id = ++this.sent;
    return new Promise((resolve, reject) => {
      this.waiting.set(id, { resolve, reject });
      this.post({ id, method, params });
    });
  }
  receive(message) {
    if (message?.jsonrpc !== '2.0') return;
    const { id, method, params = {}, result, error } = message;
    if (method === undefined) {
      const { resolve, reject } = this.waiting.get(id) ?? {};
      this.waiting.delete(id);
      if (error) reject?.(Error(error.message));
      else resolve?.(result ?? {});
      return;
    }
    if (id !== undefined) {
      const known = method === 'ping' || method === 'ui/resource-teardown';
      this.post(
        known ? { id, result: {} } : { id, error: { code: -32601, message: 'Method not found' } },
      );
      return;
    }
    if (method === 'ui/notifications/tool-input') this.on.input(params.arguments ?? {});
    if (method === 'ui/notifications/tool-result') this.on.result(params);
    if (method === 'ui/notifications/tool-cancelled') this.on.cancelled();
    if (method === 'ui/notifications/host-context-changed') this.changed(params);
  }

  /** Runs one of this server's own tools. The chat app decides whether to ask first. */
  tool(name, input) {
    return this.request('tools/call', { name, arguments: input });
  }
  get canCallTools() {
    return this.host.serverTools !== undefined;
  }
  /** Tells the assistant something without starting a turn. Fine to lose. */
  async tell(text) {
    await this.request('ui/update-model-context', { content: [{ type: 'text', text }] }).catch(
      () => {},
    );
  }
  /** Sends a message as the person, which starts the assistant's turn. */
  async say(text) {
    const { isError } = await this.request('ui/message', {
      role: 'user',
      content: [{ type: 'text', text }],
    });
    if (isError) throw Error('Message refused');
  }
  open(url) {
    return this.request('ui/open-link', { url });
  }
}
