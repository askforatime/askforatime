/**
 * A small XML reader for the answers calendar servers give, since the Workers runtime has none.
 * It reads elements, namespaces, attributes and text, and throws on anything unfinished. It
 * refuses a DOCTYPE, so no entity can be declared.
 *
 * An element is { name, namespace, attributes, children, text }, where `text` is its own text.
 */
const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const decode = (text) =>
  text.replace(/&(?:#(\d+)|#x([0-9a-f]+)|(\w+));/gi, (_, decimal, hex, name) => {
    if (name && !(name in ENTITIES)) throw Error('Incomplete calendar list');
    return name ? ENTITIES[name] : String.fromCodePoint(decimal ? +decimal : parseInt(hex, 16));
  });
const TOKEN =
  /<!--[\s\S]*?-->|<\?[\s\S]*?\?>|<!\[CDATA\[([\s\S]*?)\]\]>|<\/([^\s>]+)\s*>|<([^\s/>!?]+)((?:\s+[^\s=>/]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>|([^<]+)/y;

export function parseXml(text) {
  const root = { children: [], text: '', scope: {} },
    stack = [root];
  TOKEN.lastIndex = 0;
  while (TOKEN.lastIndex < text.length) {
    const token = TOKEN.exec(text);
    if (!token) throw Error('Incomplete calendar list');
    const [, cdata, closed, opened, attributes, empty, plain] = token,
      parent = stack.at(-1);
    if (cdata !== undefined) parent.text += cdata;
    else if (plain !== undefined) parent.text += decode(plain);
    else if (closed !== undefined) {
      if (stack.length < 2 || stack.pop().tag !== closed) throw Error('Incomplete calendar list');
    } else if (opened !== undefined) {
      const element = {
        tag: opened,
        attributes: {},
        children: [],
        text: '',
        scope: { ...parent.scope },
      };
      for (const [, name, double, single] of attributes.matchAll(
        /([^\s=]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g,
      )) {
        const value = decode(double ?? single);
        if (name === 'xmlns') element.scope[''] = value;
        else if (name.startsWith('xmlns:')) element.scope[name.slice(6)] = value;
        else element.attributes[name] = value;
      }
      const [local, prefix = ''] = opened.split(':').reverse();
      element.name = local;
      element.namespace = element.scope[prefix] ?? '';
      parent.children.push(element);
      if (!empty) stack.push(element);
    }
  }
  if (stack.length !== 1 || root.children.length !== 1) throw Error('Incomplete calendar list');
  return root.children[0];
}
export const children = (element, namespace, name) =>
  (element?.children ?? []).filter((c) => c.name === name && c.namespace === namespace);
export const child = (element, namespace, name) => children(element, namespace, name)[0];
