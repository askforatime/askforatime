#!/usr/bin/env node
/**
 * The command line surface. It holds no booking logic: it reads the service's OpenAPI
 * document, turns `--field value` options into that operation's input and calls REST.
 *
 *   askforatime https://book.example.com                       list the operations
 *   askforatime https://book.example.com availability.list --event_type 30min
 *   ASKFORATIME_OWNER_TOKEN=... askforatime https://book.example.com passes.issue --guest_email dana@example.com
 */
export class AskForATimeCli {
  constructor({ fetch = globalThis.fetch, env = process.env, out = console.log } = {}) {
    this.fetch = fetch;
    this.env = env;
    this.out = out;
  }
  headers(extra = {}) {
    const token = this.env.ASKFORATIME_OWNER_TOKEN;
    return {
      'User-Agent': 'askforatime-cli',
      ...(token && { Authorization: 'Bearer ' + token }),
      ...extra,
    };
  }
  async document(origin) {
    const response = await this.fetch(
      new Request(origin + '/api/v1/openapi.json', { headers: this.headers() }),
    );
    if (!response.ok)
      throw Error('No booking API at ' + origin + ' (HTTP ' + response.status + ')');
    return response.json();
  }
  static options(args) {
    const input = {};
    for (let i = 0; i < args.length; i += 2) {
      const name = args[i]?.replace(/^--/, '');
      if (!args[i]?.startsWith('--') || args[i + 1] === undefined)
        throw Error('Write each field as --name value');
      input[name] = args[i + 1];
    }
    return input;
  }
  async run([origin = this.env.ASKFORATIME_ORIGIN, name, ...args]) {
    if (!origin) throw Error('Usage: askforatime <origin> [operation] [--field value]...');
    origin = origin.replace(/\/$/, '');
    const paths = (await this.document(origin)).paths;
    if (!name || name === 'list') {
      for (const [path, verbs] of Object.entries(paths)) {
        const [verb, spec] = Object.entries(verbs)[0];
        const fields =
          spec.parameters?.map((p) => p.name) ??
          Object.keys(spec.requestBody.content['application/json'].schema.properties);
        this.out(
          spec.operationId + '  ' + fields.map((f) => '--' + f).join(' ') + '\n    ' + spec.summary,
        );
      }
      return 0;
    }
    const verbs = paths['/api/v1/' + name];
    if (!verbs) throw Error('Unknown operation: ' + name + '. Run without one to list them.');
    const input = AskForATimeCli.options(args),
      url = new URL(origin + '/api/v1/' + name);
    let request;
    if (verbs.get) {
      for (const [field, value] of Object.entries(input)) url.searchParams.set(field, value);
      request = new Request(url, { headers: this.headers() });
    } else {
      const properties = verbs.post.requestBody.content['application/json'].schema.properties;
      for (const [field, value] of Object.entries(input)) {
        if (properties[field]?.type === 'integer' && /^-?\d+$/.test(value))
          input[field] = Number(value);
        if (properties[field]?.type === 'array')
          input[field] = value
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean);
      }
      request = new Request(url, {
        method: 'POST',
        headers: this.headers({ 'Content-Type': 'application/json' }),
        body: JSON.stringify(input),
      });
    }
    const response = await this.fetch(request),
      body = await response.json();
    this.out(JSON.stringify(body, null, 2));
    return response.ok ? 0 : 1;
  }
}

if (process.argv[1] && import.meta.url === new URL('file://' + process.argv[1]).href) {
  new AskForATimeCli().run(process.argv.slice(2)).then(
    (code) => process.exit(code),
    (error) => {
      console.error(error.message);
      process.exit(2);
    },
  );
}
