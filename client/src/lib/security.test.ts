import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { sanitizeRichTextHtmlForDisplay } from './richTextDisplay';
import { escapeHtml, sanitizeHrefOrSrc } from './server/htmlEscape';

describe('security helpers', () => {
  it('escapes HTML special characters', () => {
    assert.equal(
      escapeHtml(`<script>alert("x&'y")</script>`),
      '&lt;script&gt;alert(&quot;x&amp;&#39;y&quot;)&lt;/script&gt;',
    );
  });

  it('rejects unsafe URL schemes', () => {
    assert.equal(sanitizeHrefOrSrc('javascript:alert(1)'), '');
    assert.equal(sanitizeHrefOrSrc('data:text/html,<script>alert(1)</script>'), '');
    assert.equal(sanitizeHrefOrSrc('//evil.example/x.png'), '');
    assert.equal(sanitizeHrefOrSrc('/logo.jpg'), '/logo.jpg');
    assert.equal(sanitizeHrefOrSrc('https://cdn.example.com/a.jpg'), 'https://cdn.example.com/a.jpg');
  });

  it('sanitizes rich text safely during SSR without DOMParser', () => {
    const dirty =
      '<p style="color: red; background-image: url(javascript:alert(1))" onclick="alert(1)">Hello <script>alert(1)</script><img src=x onerror=alert(1)><strong>World</strong></p>';
    const clean = sanitizeRichTextHtmlForDisplay(dirty);
    assert.ok(!clean.includes('<script'));
    assert.ok(!clean.includes('alert(1)'));
    assert.ok(!clean.includes('onclick'));
    assert.ok(!clean.includes('onerror'));
    assert.ok(!clean.includes('url('));
    assert.ok(clean.includes('style="color: red"'));
    assert.ok(clean.includes('<strong>World</strong>'));
  });
});
