/**
 * HTML that escapes by default. `markup` is a tagged template: every value placed in it is
 * escaped unless it is already Html (from `markup`, `raw` or `link`). A list is joined, and
 * nothing, false or an empty string adds nothing.
 *
 *   markup`<p>${name}</p>`          // name is escaped
 *   markup`<div>${raw(svg)}</div>`  // svg is trusted markup from this codebase
 *
 * It is not called `html` because Prettier would then reformat the markup inside, which would
 * change the bytes served.
 */
export class Html {
  constructor(text) {
    this.text = text;
  }
  toString() {
    return this.text;
  }
}

export const esc = (v) =>
  String(v).replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
  );

const render = (value) => {
  if (value instanceof Html) return value.text;
  if (Array.isArray(value)) return value.map(render).join('');
  if (value == null || value === false) return '';
  return esc(value);
};

export function markup(strings, ...values) {
  return new Html(strings.reduce((out, s, i) => out + render(values[i - 1]) + s));
}

/** Markup written in this codebase, never anything from a request, a guest or a provider. */
export const raw = (text) => new Html(String(text));

export const link = (href, label) => markup`<a href="${href}">${label}</a>`;
