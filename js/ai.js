import { createSSEParser, extractDelta, normalizeEndpoint, stripTranslation, contentToText } from './core.js';

export class AIError extends Error {
  constructor(message, { status = 0, hint = '' } = {}) {
    super(message);
    this.name = 'AIError';
    this.status = status;
    this.hint = hint;
  }
}

function providerMessage(raw) {
  try {
    const data = JSON.parse(raw);
    return data?.error?.message || data?.message || '';
  } catch {
    return String(raw || '').slice(0, 180);
  }
}

function httpError(status, raw) {
  const detail = providerMessage(raw);
  const suffix = detail ? ` · ${detail}` : '';
  let message;
  if (status === 401 || status === 403) message = 'API anahtarı reddedildi';
  else if (status === 404) message = 'Uç nokta veya model bulunamadı';
  else if (status === 429) message = 'Hız limiti veya kota doldu';
  else if (status >= 500) message = 'Sağlayıcı tarafında hata';
  else message = `İstek başarısız (${status})`;
  const hint = status === 404
    ? 'Base URL ve model adını kontrol et.'
    : status === 401 || status === 403
      ? 'Anahtarı ve sağlayıcının yetkisini kontrol et.'
      : status === 429
        ? 'Kısa bir süre sonra yeniden dene.'
        : '';
  return new AIError(`${message}${suffix}`, { status, hint });
}

function authHeaders(settings) {
  const headers = { 'Content-Type': 'application/json' };
  if (settings.apiKey) headers.Authorization = `Bearer ${settings.apiKey}`;
  return headers;
}

export async function chat({
  settings,
  messages,
  temperature = 0.2,
  stream = true,
  signal,
  onDelta,
  maxTokens,
} = {}) {
  if (!settings?.baseUrl) throw new AIError('Base URL ayarlanmamış');
  if (!settings?.model) throw new AIError('Model adı ayarlanmamış');

  const endpoint = normalizeEndpoint(settings.baseUrl);
  const body = {
    model: settings.model,
    messages,
    temperature,
    stream,
  };
  if (maxTokens) body.max_tokens = maxTokens;

  let response;
  try {
    response = await fetch(endpoint, {
      method: 'POST',
      headers: authHeaders(settings),
      body: JSON.stringify(body),
      signal,
    });
  } catch (error) {
    if (error?.name === 'AbortError') throw error;
    throw new AIError('Uç noktaya ulaşılamadı', {
      hint: 'Adresi ve bağlantıyı kontrol et. Tarayıcı CORS engeli koyuyorsa sağlayıcının tarayıcıdan çağrıya izin vermesi gerekir.',
    });
  }

  if (!response.ok) {
    const raw = await response.text().catch(() => '');
    throw httpError(response.status, raw);
  }

  const contentType = response.headers.get('content-type') || '';

  if (!stream || !response.body || !contentType.includes('text/event-stream')) {
    const raw = await response.text();
    let data;
    try {
      data = JSON.parse(raw);
    } catch {
      throw new AIError('Yanıt okunamadı', { hint: 'Sağlayıcı geçerli JSON döndürmedi.' });
    }
    if (data?.error) {
      throw new AIError(data.error.message || 'Sağlayıcı hata döndürdü');
    }
    const text = contentToText(data?.choices?.[0]?.message?.content) || contentToText(data?.choices?.[0]?.text);
    if (!text.trim()) throw new AIError('Model boş yanıt döndürdü');
    onDelta?.(text);
    return text;
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let text = '';
  let streamError = '';

  const parser = createSSEParser((payload) => {
    if (payload?.error) {
      streamError = payload.error.message || 'Akış sırasında hata';
      return;
    }
    const delta = extractDelta(payload);
    if (!delta) return;
    text += delta;
    onDelta?.(text);
  });

  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      parser.push(decoder.decode(value, { stream: true }));
    }
    parser.push(decoder.decode());
    parser.flush();
  } finally {
    try {
      reader.releaseLock();
    } catch {
      /* yoksay */
    }
  }

  if (streamError) throw new AIError(streamError);
  if (!text.trim()) throw new AIError('Model boş yanıt döndürdü');
  return text;
}

export function translationMessages(from, to, text) {
  return [
    {
      role: 'system',
      content: [
        `Sen profesyonel bir simultane tercümansın. Metni ${from.name} dilinden ${to.name} diline çevir.`,
        'Yalnızca çeviriyi yaz. Açıklama, etiket, tırnak veya not ekleme.',
        'Konuşma tonunu ve hitap biçimini koru. Özel adları, sayıları ve teknik terimleri olduğu gibi bırak.',
        'Yarım bir cümleyi tamamlama.',
      ].join(' '),
    },
    { role: 'user', content: text },
  ];
}

export async function translateText({ settings, text, from, to, signal, onDelta }) {
  const raw = await chat({
    settings,
    messages: translationMessages(from, to, text),
    temperature: Math.min(Number(settings.temperature) || 0.2, 0.4),
    stream: true,
    signal,
    onDelta: (partial) => onDelta?.(stripTranslation(partial)),
  });
  return stripTranslation(raw);
}

export function summaryMessages(turns, langA, langB) {
  let transcript = turns
    .map((turn) => {
      const from = turn.side === 'a' ? langA : langB;
      const to = turn.side === 'a' ? langB : langA;
      return `${turn.side === 'a' ? 'Sen' : 'Karşı taraf'} (${from.name}): ${turn.text}\nÇeviri (${to.name}): ${turn.translation}`;
    })
    .join('\n\n');

  if (transcript.length > 24000) transcript = transcript.slice(-24000);

  return [
    {
      role: 'system',
      content: [
        'Aşağıdaki iki dilli konuşma dökümünü Türkçe özetle.',
        'Kısa bir özet yaz; ardından "Ana noktalar" ve varsa "Yapılacaklar" başlıkları altında madde işaretleri kullan.',
        'Dökümde olmayan bilgi ekleme. En fazla 180 kelime kullan.',
      ].join(' '),
    },
    { role: 'user', content: transcript },
  ];
}

export async function summarize({ settings, turns, langA, langB, signal, onDelta }) {
  return chat({
    settings,
    messages: summaryMessages(turns, langA, langB),
    temperature: 0.2,
    stream: true,
    signal,
    onDelta,
  });
}

export async function testConnection(settings) {
  const started = performance.now();
  await chat({
    settings,
    messages: [
      { role: 'user', content: 'Yanıt olarak yalnızca OK yaz.' },
    ],
    temperature: 0,
    stream: false,
  });
  return Math.round(performance.now() - started);
}
