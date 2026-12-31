/**
 * Just enough Markdown for the guides in docs/guides: front matter, headings with anchors,
 * paragraphs, lists, tables, fenced code, quotes (drawn as Tim's notes) and inline code,
 * bold, italics and links. Everything else is escaped as text. No dependencies, so the site
 * builds with Node alone, as the Worker does.
 */

export const esc = (v) =>
  String(v).replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
  );

/** The anchor GitHub gives a heading, so links work the same on GitHub and on the site. */
export const slugify = (text) =>
  text
    .toLowerCase()
    .replace(/[`*_]/g, '')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/[^\p{L}\p{N}\s-]/gu, '')
    .trim()
    .replace(/\s/g, '-');

export function frontMatter(source) {
  const match = /^---\n([\s\S]*?)\n---\n/.exec(source);
  if (!match) return { meta: {}, body: source };
  const meta = Object.fromEntries(
    match[1].split('\n').map((line) => {
      const at = line.indexOf(':');
      // A value with a colon in it is quoted, so GitHub reads it as YAML too.
      return [
        line.slice(0, at).trim(),
        line
          .slice(at + 1)
          .trim()
          .replace(/^(["'])(.*)\1$/, '$2'),
      ];
    }),
  );
  return { meta, body: source.slice(match[0].length) };
}

/** Inline Markdown to HTML. `link` maps a Markdown href to the href the site serves. */
export function inline(text, link = (href) => href) {
  const codes = [];
  let html = esc(text).replace(/`([^`]+)`/g, (_, code) => {
    codes.push('<code>' + code + '</code>');
    return '\u0000' + (codes.length - 1) + '\u0000';
  });
  html = html
    .replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_, label, href) => {
      const target = link(href.replace(/&amp;/g, '&'));
      const external = /^https?:/.test(target);
      return (
        '<a href="' + esc(target) + '"' + (external ? ' rel="noopener"' : '') + '>' + label + '</a>'
      );
    })
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    .replace(/(^|[^*\w])\*([^*\s][^*]*)\*/g, '$1<em>$2</em>')
    .replace(/(^|[^\w])_([^_\s][^_]*?)_(?!\w)/g, '$1<em>$2</em>');
  return html.replace(/\u0000(\d+)\u0000/g, (_, i) => codes[i]);
}

const cells = (row) =>
  row
    .trim()
    .replace(/^\||\|$/g, '')
    .split('|')
    .map((c) => c.trim());

/** Markdown to HTML, with the h2 headings returned for a table of contents. */
export function render(markdown, { link } = {}) {
  const lines = markdown.replace(/\r/g, '').split('\n'),
    out = [],
    toc = [];
  let i = 0;
  const para = (text) => '<p>' + inline(text, link) + '</p>';
  while (i < lines.length) {
    const line = lines[i];
    if (!line.trim()) {
      i++;
      continue;
    }
    const fence = /^```(\w*)/.exec(line);
    if (fence) {
      const code = [];
      while (++i < lines.length && !lines[i].startsWith('```')) code.push(lines[i]);
      i++;
      out.push(
        '<pre' +
          (fence[1] ? ' data-lang="' + fence[1] + '"' : '') +
          '><code>' +
          esc(code.join('\n')) +
          '</code></pre>',
      );
      continue;
    }
    const heading = /^(#{1,4})\s+(.*)$/.exec(line);
    if (heading) {
      const level = heading[1].length,
        id = slugify(heading[2]);
      if (level === 2) toc.push({ id, text: heading[2] });
      out.push('<h' + level + ' id="' + id + '">' + inline(heading[2], link) + '</h' + level + '>');
      i++;
      continue;
    }
    if (line.startsWith('|')) {
      const rows = [];
      while (i < lines.length && lines[i].startsWith('|')) rows.push(cells(lines[i++]));
      const [head, , ...body] = rows;
      out.push(
        '<div class="table"><table><thead><tr>' +
          head.map((c) => '<th>' + inline(c, link) + '</th>').join('') +
          '</tr></thead><tbody>' +
          body
            .map(
              (r) => '<tr>' + r.map((c) => '<td>' + inline(c, link) + '</td>').join('') + '</tr>',
            )
            .join('') +
          '</tbody></table></div>',
      );
      continue;
    }
    if (line.startsWith('>')) {
      const quote = [];
      while (i < lines.length && lines[i].startsWith('>'))
        quote.push(lines[i++].replace(/^>\s?/, ''));
      out.push('<aside class="note">' + para(quote.join(' ')) + '</aside>');
      continue;
    }
    const item = /^(\s*)(-|\d+\.)\s+/;
    if (item.test(line)) {
      const ordered = /\d/.test(item.exec(line)[2]),
        items = [];
      while (i < lines.length && (item.test(lines[i]) || /^\s{2,}\S/.test(lines[i]))) {
        if (item.test(lines[i])) items.push(lines[i].replace(item, ''));
        else items[items.length - 1] += ' ' + lines[i].trim();
        i++;
      }
      const tag = ordered ? 'ol' : 'ul';
      out.push(
        '<' +
          tag +
          '>' +
          items.map((t) => '<li>' + inline(t, link) + '</li>').join('') +
          '</' +
          tag +
          '>',
      );
      continue;
    }
    const text = [];
    while (
      i < lines.length &&
      lines[i].trim() &&
      !/^(#{1,4}\s|```|\||>|\s*(-|\d+\.)\s)/.test(lines[i])
    )
      text.push(lines[i++].trim());
    out.push(para(text.join(' ')));
  }
  return { html: out.join('\n'), toc };
}
