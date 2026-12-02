import test from 'node:test';
import assert from 'node:assert/strict';

import {
  createSSEParser,
  extractDelta,
  formatDuration,
  normalizeEndpoint,
  renderMarkdownLite,
  sessionToMarkdown,
  stripTranslation,
} from '../js/core.js';

test('normalizeEndpoint her biçimi tek uç noktaya çevirir', () => {
  assert.equal(normalizeEndpoint('https://api.openai.com'), 'https://api.openai.com/v1/chat/completions');
  assert.equal(normalizeEndpoint('https://api.openai.com/'), 'https://api.openai.com/v1/chat/completions');
  assert.equal(normalizeEndpoint('https://api.openai.com/v1'), 'https://api.openai.com/v1/chat/completions');
  assert.equal(normalizeEndpoint('https://api.openai.com/v1/chat/completions'), 'https://api.openai.com/v1/chat/completions');
  assert.equal(normalizeEndpoint('http://127.0.0.1:8787'), 'http://127.0.0.1:8787/v1/chat/completions');
  assert.equal(normalizeEndpoint('api.example.com/v1'), 'https://api.example.com/v1/chat/completions');
  assert.equal(normalizeEndpoint('https://openrouter.ai/api/v1'), 'https://openrouter.ai/api/v1/chat/completions');
});

test('normalizeEndpoint geçersiz protokolü reddeder', () => {
  assert.throws(() => normalizeEndpoint('ftp://example.com'), /http/);
  assert.throws(() => normalizeEndpoint(''), /boş/);
});

test('stripTranslation kod bloğunu ve tırnakları temizler', () => {
  assert.equal(stripTranslation('```\nMerhaba\n```'), 'Merhaba');
  assert.equal(stripTranslation('"Merhaba dünya"'), 'Merhaba dünya');
  assert.equal(stripTranslation('“Merhaba”'), 'Merhaba');
  assert.equal(stripTranslation('  Merhaba  '), 'Merhaba');
});

test('SSE ayrıştırıcısı parçalı akışı birleştirir', () => {
  const deltas = [];
  const parser = createSSEParser((payload) => deltas.push(extractDelta(payload)));

  parser.push('data: {"choices":[{"delta":{"content":"Mer"}}]}\n\n');
  parser.push('data: {"choices":[{"delta":{"content":"haba"}}]}\r\n\r\nda');
  parser.push('ta: {"choices":[{"delta":{"content":" dünya"}}]}\n\n');
  parser.push('data: [DONE]\n\n');
  parser.flush();

  assert.deepEqual(deltas.filter(Boolean), ['Mer', 'haba', ' dünya']);
});

test('formatDuration saat ve dakikayı doğru yazar', () => {
  assert.equal(formatDuration(0), '00:00');
  assert.equal(formatDuration(65_000), '01:05');
  assert.equal(formatDuration(3_725_000), '1:02:05');
});

test('renderMarkdownLite kullanıcı metnini kaçırır', () => {
  const html = renderMarkdownLite('<script>alert(1)</script>\n\n- **bir** madde');
  assert.ok(!html.includes('<script>'));
  assert.ok(html.includes('&lt;script&gt;'));
  assert.ok(html.includes('<strong>bir</strong>'));
  assert.ok(html.includes('<li>'));
});

test('sessionToMarkdown dökümü ve özeti yazar', () => {
  const markdown = sessionToMarkdown({
    startedAt: 0,
    summary: 'Kısa özet',
    turns: [{
      side: 'a',
      from: 'tr',
      to: 'en',
      text: 'Merhaba',
      translation: 'Hello',
      ts: 0,
    }],
  }, {
    langA: { code: 'tr' },
    langB: { code: 'en' },
  });

  assert.ok(markdown.includes('languages: tr -> en'));
  assert.ok(markdown.includes('Merhaba'));
  assert.ok(markdown.includes('**EN:** Hello'));
  assert.ok(markdown.includes('## Özet'));
});
