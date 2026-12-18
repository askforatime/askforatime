import test from 'node:test';
import assert from 'node:assert/strict';
import { link, markup, raw } from '../src/surfaces/html.js';

test('markup escapes every value unless it is already markup', () => {
  const name = '<script>"x" & \'y\'</script>';
  assert.equal(
    String(markup`<p title="${name}">${name}</p>`),
    '<p title="&lt;script&gt;&quot;x&quot; &amp; &#39;y&#39;&lt;/script&gt;">&lt;script&gt;&quot;x&quot; &amp; &#39;y&#39;&lt;/script&gt;</p>',
  );
  assert.equal(
    String(markup`<div>${raw('<b>ok</b>')}${markup`<i>${'<'}</i>`}</div>`),
    '<div><b>ok</b><i>&lt;</i></div>',
  );
  assert.equal(String(markup`${['a', markup`<br>`, '<']}`), 'a<br>&lt;');
  assert.equal(String(markup`[${null}${undefined}${false}${''}${0}]`), '[0]');
  assert.equal(
    String(link('/a?b=1&c="2"', 'Go <now>')),
    '<a href="/a?b=1&amp;c=&quot;2&quot;">Go &lt;now&gt;</a>',
  );
});
