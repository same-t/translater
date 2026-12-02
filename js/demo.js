export const DEMO_TURNS = [
  {
    side: 'a',
    offset: 0,
    text: 'Merhaba, toplantıya katıldığın için teşekkürler. Yeni entegrasyonu konuşalım mı?',
    translation: 'Hi, thanks for joining. Shall we talk about the new integration?',
  },
  {
    side: 'b',
    offset: 24000,
    text: 'Sure. I have about twenty minutes before my next call.',
    translation: 'Tabii. Bir sonraki görüşmemden önce yaklaşık yirmi dakikam var.',
  },
  {
    side: 'a',
    offset: 61000,
    text: 'Harika. Önce zaman çizelgesini netleştirelim. API tarafı cuma günü hazır olur mu?',
    translation: "Great. Let's clarify the timeline first. Will the API side be ready by Friday?",
  },
  {
    side: 'b',
    offset: 97000,
    text: 'The endpoints are ready, but we still need to test error handling and rate limits.',
    translation: 'Uç noktalar hazır, ancak hata yönetimini ve hız limitlerini hâlâ test etmemiz gerekiyor.',
  },
  {
    side: 'a',
    offset: 132000,
    text: 'Anladım. Testleri pazartesiye kadar tamamlayabiliriz. Riskli bir nokta görüyor musun?',
    translation: 'Understood. We can finish the tests by Monday. Do you see any risky spots?',
  },
  {
    side: 'b',
    offset: 168000,
    text: 'Only the retry logic. If the provider times out, we should fail gracefully instead of retrying forever.',
    translation: 'Sadece yeniden deneme mantığı. Sağlayıcı zaman aşımına uğrarsa, sonsuza kadar denemek yerine düzgün biçimde vazgeçmeliyiz.',
  },
];

export function demoSession() {
  const startedAt = Date.now() - 190000;
  return {
    id: `demo-${Date.now()}`,
    startedAt,
    summary: '',
    turns: DEMO_TURNS.map((turn, index) => ({
      id: `demo-${index}-${Date.now()}`,
      side: turn.side,
      from: turn.side === 'a' ? 'tr' : 'en',
      to: turn.side === 'a' ? 'en' : 'tr',
      text: turn.text,
      translation: turn.translation,
      ts: startedAt + turn.offset,
      latency: 780 + index * 60,
      pending: false,
    })),
  };
}
