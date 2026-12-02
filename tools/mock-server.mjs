import { createServer } from 'node:http';

const port = Number(process.env.MOCK_PORT || 8787);
const host = process.env.MOCK_HOST || '127.0.0.1';

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

const TRANSLATIONS = {
  'Merhaba, toplantıya katıldığın için teşekkürler. Yeni entegrasyonu konuşalım mı?':
    'Hi, thanks for joining. Shall we talk about the new integration?',
  'Hello, this is a test.':
    'Merhaba, bu bir deneme.',
  'API tarafı cuma günü hazır olur mu?':
    'Will the API side be ready by Friday?',
};

const SUMMARY = `Görüşmede yeni entegrasyonun zaman çizelgesi ve test planı ele alındı. API'nin cuma günü hazır olması, testlerin pazartesiye kadar bitmesi kararlaştırıldı.

**Ana noktalar**
- Hata yönetimi ve hız limiti testleri pazartesiye kadar tamamlanacak.
- Yeniden deneme mantığı riskli; sonsuz döngü yerine kontrollü vazgeçme önerildi.

**Yapılacaklar**
- Hata yönetimi testlerini yaz.
- Zaman aşımı sınırını belirle.`;

function sleep(ms) {
  return new Promise((resolvePromise) => setTimeout(resolvePromise, ms));
}

function readBody(request) {
  return new Promise((resolvePromise, reject) => {
    let data = '';
    request.on('data', (chunk) => {
      data += chunk;
      if (data.length > 1_000_000) {
        reject(new Error('Gövde çok büyük'));
        request.destroy();
      }
    });
    request.on('end', () => resolvePromise(data));
    request.on('error', reject);
  });
}

function targetLanguage(messages) {
  const system = messages.find((message) => message.role === 'system')?.content || '';
  const match = system.match(/dilinden\s+(.+?)\s+diline/);
  return match?.[1] || 'English';
}

async function streamText(response, text) {
  response.writeHead(200, {
    ...CORS,
    'Content-Type': 'text/event-stream; charset=utf-8',
    'Cache-Control': 'no-cache',
    Connection: 'keep-alive',
  });

  const chunks = text.match(/\S+\s*/g) || [text];
  for (const chunk of chunks) {
    response.write(`data: ${JSON.stringify({ choices: [{ delta: { content: chunk } }] })}\n\n`);
    await sleep(12);
  }
  response.write('data: [DONE]\n\n');
  response.end();
}

const server = createServer(async (request, response) => {
  if (request.method === 'OPTIONS') {
    response.writeHead(204, CORS);
    response.end();
    return;
  }

  if (request.method !== 'POST' || request.url !== '/v1/chat/completions') {
    response.writeHead(404, { ...CORS, 'Content-Type': 'application/json; charset=utf-8' });
    response.end(JSON.stringify({ error: { message: 'Yalnızca /v1/chat/completions desteklenir' } }));
    return;
  }

  try {
    const body = JSON.parse(await readBody(request));
    const messages = Array.isArray(body.messages) ? body.messages : [];
    const system = messages.find((message) => message.role === 'system')?.content || '';
    const userText = messages.filter((message) => message.role === 'user').map((message) => message.content).join('\n');

    let text;
    if (system.includes('özetle')) {
      text = SUMMARY;
    } else if (userText.includes('yalnızca OK')) {
      text = 'OK';
    } else {
      const to = targetLanguage(messages);
      text = TRANSLATIONS[userText.trim()] || `[${to}] ${userText}`;
    }

    if (body.stream === false) {
      await sleep(80);
      response.writeHead(200, { ...CORS, 'Content-Type': 'application/json; charset=utf-8' });
      response.end(JSON.stringify({
        id: 'mock-1',
        object: 'chat.completion',
        model: body.model || 'mock',
        choices: [{ index: 0, message: { role: 'assistant', content: text }, finish_reason: 'stop' }],
      }));
      return;
    }

    await streamText(response, text);
  } catch (error) {
    response.writeHead(400, { ...CORS, 'Content-Type': 'application/json; charset=utf-8' });
    response.end(JSON.stringify({ error: { message: error.message } }));
  }
});

server.listen(port, host, () => {
  console.log(`Mock OpenAI uç noktası: http://${host}:${port}/v1/chat/completions`);
});
