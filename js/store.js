const SETTINGS_KEY = 'translater.settings.v1';
const SESSION_KEY = 'translater.session.v1';

export const DEFAULT_SETTINGS = Object.freeze({
  baseUrl: 'https://api.openai.com',
  apiKey: '',
  model: 'gpt-4o-mini',
  temperature: 0.2,
  ttsEnabled: true,
  ttsRate: 1,
  saveHistory: true,
  storeKey: true,
  langA: 'tr',
  langB: 'en',
});

function read(key) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

export function loadSettings() {
  const stored = read(SETTINGS_KEY);
  if (!stored || typeof stored !== 'object') return { ...DEFAULT_SETTINGS };
  return {
    ...DEFAULT_SETTINGS,
    ...stored,
    temperature: Number.isFinite(Number(stored.temperature)) ? Number(stored.temperature) : DEFAULT_SETTINGS.temperature,
    ttsRate: Number.isFinite(Number(stored.ttsRate)) ? Number(stored.ttsRate) : DEFAULT_SETTINGS.ttsRate,
  };
}

export function saveSettings(settings) {
  try {
    const payload = { ...settings };
    if (!payload.storeKey) payload.apiKey = '';
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(payload));
  } catch {
    /* depolama kapalı olabilir */
  }
}

export function loadSession() {
  const stored = read(SESSION_KEY);
  if (!stored || !Array.isArray(stored.turns)) return null;
  return {
    id: stored.id || `s-${Date.now()}`,
    startedAt: Number(stored.startedAt) || null,
    turns: stored.turns
      .filter((turn) => turn && typeof turn.text === 'string' && typeof turn.side === 'string')
      .map((turn) => {
        const wasPending = Boolean(turn.pending);
        return {
          ...turn,
          pending: false,
          translation: typeof turn.translation === 'string' ? turn.translation : '',
          latency: Number(turn.latency) || 0,
          error: turn.error || (wasPending ? 'Çeviri tamamlanmadı' : ''),
        };
      }),
    summary: typeof stored.summary === 'string' ? stored.summary : '',
  };
}

export function saveSession(session) {
  try {
    if (!session) {
      localStorage.removeItem(SESSION_KEY);
      return;
    }
    const payload = {
      id: session.id,
      startedAt: session.startedAt,
      summary: session.summary || '',
      turns: session.turns.map((turn) => ({
        id: turn.id,
        side: turn.side,
        from: turn.from,
        to: turn.to,
        text: turn.text,
        translation: turn.translation || '',
        ts: turn.ts,
        latency: turn.latency || 0,
        error: turn.error || '',
        pending: Boolean(turn.pending),
      })),
    };
    localStorage.setItem(SESSION_KEY, JSON.stringify(payload));
  } catch {
    /* depolama kapalı olabilir */
  }
}

export function clearLocalData() {
  try {
    localStorage.removeItem(SETTINGS_KEY);
    localStorage.removeItem(SESSION_KEY);
  } catch {
    /* yoksay */
  }
}
