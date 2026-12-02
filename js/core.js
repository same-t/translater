const QUOTE_PAIRS = [
  ['"', '"'],
  ['“', '”'],
  ["'", "'"],
];

export function normalizeEndpoint(raw) {
  let value = String(raw ?? '').trim();
  if (!value) throw new Error('Base URL boş olamaz');
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(value)) value = `https://${value}`;

  let url;
  try {
    url = new URL(value);
  } catch {
    throw new Error('Geçerli bir adres gir');
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new Error('Adres http veya https ile başlamalı');
  }

  url.hash = '';
  url.search = '';
  let path = url.pathname.replace(/\/+$/, '');
  if (/\/chat\/completions$/i.test(path)) {
    path = path.slice(0, -'/chat/completions'.length);
  }
  if (/\/v1$/i.test(path)) path = path.replace(/\/v1$/i, '/v1');
  else path += '/v1';
  if (!path.startsWith('/')) path = `/${path}`;

  url.pathname = `${path}/chat/completions`;
  return url.toString();
}

export function isLocalEndpoint(baseUrl) {
  try {
    const host = new URL(normalizeEndpoint(baseUrl)).hostname.toLowerCase();
    return host === 'localhost' || host === '127.0.0.1' || host === '::1' || host === '0.0.0.0' || host.endsWith('.local');
  } catch {
    return false;
  }
}

export function stripTranslation(text) {
  let value = String(text ?? '').trim();
  const fenced = value.match(/^```[a-z0-9-]*\s*\n?([\s\S]*?)\n?```$/i);
  if (fenced) value = fenced[1].trim();

  for (const [open, close] of QUOTE_PAIRS) {
    if (value.length > 2 && value.startsWith(open) && value.endsWith(close)) {
      value = value.slice(1, -1).trim();
      break;
    }
  }
  return value;
}

export function extractDelta(payload) {
  const choice = payload?.choices?.[0];
  if (!choice) return '';
  return contentToText(choice.delta?.content) || contentToText(choice.message?.content) || contentToText(choice.text);
}

export function contentToText(content) {
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) {
    return content
      .map((part) => (typeof part === 'string' ? part : part?.text ?? ''))
      .join('');
  }
  return '';
}

export function createSSEParser(onData) {
  let buffer = '';

  const emit = (block) => {
    const dataLines = [];
    for (const line of block.split('\n')) {
      if (line.startsWith('data:')) dataLines.push(line.slice(5).replace(/^ /, ''));
    }
    if (!dataLines.length) return;
    const raw = dataLines.join('\n').trim();
    if (!raw || raw === '[DONE]') return;
    try {
      onData(JSON.parse(raw));
    } catch {
      /* keepalive veya yarım kalan satır */
    }
  };

  return {
    push(chunk) {
      buffer = (buffer + chunk).replace(/\r\n/g, '\n');
      let index;
      while ((index = buffer.indexOf('\n\n')) !== -1) {
        emit(buffer.slice(0, index));
        buffer = buffer.slice(index + 2);
      }
    },
    flush() {
      if (!buffer.trim()) return;
      emit(buffer);
      buffer = '';
    },
  };
}

export function formatDuration(ms) {
  const total = Math.max(0, Math.floor(Number(ms || 0) / 1000));
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const seconds = total % 60;
  if (hours > 0) {
    return `${hours}:${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
  }
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
}

export function formatClock(timestamp) {
  const date = new Date(timestamp == null ? Date.now() : Number(timestamp));
  return new Intl.DateTimeFormat('tr-TR', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(date);
}

export function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function inlineMarkdown(value) {
  return value
    .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
    .replace(/`(.+?)`/g, '<code>$1</code>');
}

export function renderMarkdownLite(text) {
  const lines = escapeHtml(text).split('\n');
  const out = [];
  let inList = false;

  const closeList = () => {
    if (inList) {
      out.push('</ul>');
      inList = false;
    }
  };

  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) {
      closeList();
      continue;
    }

    if (/^[-*•]\s+/.test(trimmed)) {
      if (!inList) {
        out.push('<ul>');
        inList = true;
      }
      out.push(`<li>${inlineMarkdown(trimmed.replace(/^[-*•]\s+/, ''))}</li>`);
      continue;
    }

    closeList();

    const heading = trimmed.match(/^(#{1,4})\s+(.*)$/);
    if (heading) {
      const level = Math.min(4, heading[1].length + 1);
      out.push(`<h${level}>${inlineMarkdown(heading[2])}</h${level}>`);
      continue;
    }

    out.push(`<p>${inlineMarkdown(trimmed)}</p>`);
  }

  closeList();
  return out.join('');
}

export function sessionToMarkdown(session, { langA, langB }) {
  const started = session?.startedAt ? new Date(session.startedAt) : new Date();
  const lines = [
    '---',
    'title: Translater görüşmesi',
    `date: ${started.toISOString()}`,
    `languages: ${langA.code} -> ${langB.code}`,
    `turns: ${session?.turns?.length ?? 0}`,
    '---',
    '',
    '# Görüşme',
    '',
  ];

  for (const turn of session?.turns ?? []) {
    const from = turn.side === 'a' ? langA : langB;
    const to = turn.side === 'a' ? langB : langA;
    lines.push(
      `## ${formatClock(turn.ts)} · ${turn.side === 'a' ? 'Sen' : 'Karşı taraf'} (${from.code.toUpperCase()})`,
      '',
      turn.text,
      '',
      `**${to.code.toUpperCase()}:** ${turn.translation || '—'}`,
      '',
    );
  }

  if (session?.summary) {
    lines.push('## Özet', '', session.summary, '');
  }

  return lines.join('\n');
}
