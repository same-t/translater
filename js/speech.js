const Recognition = typeof window !== 'undefined'
  ? (window.SpeechRecognition || window.webkitSpeechRecognition)
  : null;

let voices = [];

export function speechRecognitionSupported() {
  return Boolean(Recognition);
}

export function speechSynthesisSupported() {
  return typeof window !== 'undefined' && 'speechSynthesis' in window;
}

export function primeVoices() {
  if (!speechSynthesisSupported()) return;
  const load = () => {
    voices = window.speechSynthesis.getVoices() || [];
  };
  load();
  if (typeof window.speechSynthesis.addEventListener === 'function') {
    window.speechSynthesis.addEventListener('voiceschanged', load);
  } else {
    window.speechSynthesis.onvoiceschanged = load;
  }
}

export class SpeechSession {
  constructor({ lang, onInterim, onFinal, onError, onState }) {
    this.lang = lang;
    this.onInterim = onInterim;
    this.onFinal = onFinal;
    this.onError = onError;
    this.onState = onState;
    this.active = false;
    this.paused = false;
    this.rec = null;
    this.timer = null;
  }

  start() {
    if (!Recognition) {
      this.onError?.('Bu tarayıcı konuşma tanımayı desteklemiyor.');
      return;
    }
    if (this.active) return;
    this.active = true;
    this.paused = false;
    this.ensure();
    this.begin();
    this.onState?.('listening');
  }

  ensure() {
    if (this.rec) return;
    const rec = new Recognition();
    rec.lang = this.lang.bcp47;
    rec.continuous = false;
    rec.interimResults = true;
    rec.maxAlternatives = 1;

    rec.onresult = (event) => {
      let interim = '';
      let final = '';
      for (let index = event.resultIndex; index < event.results.length; index += 1) {
        const result = event.results[index];
        const text = result[0]?.transcript ?? '';
        if (result.isFinal) final += text;
        else interim += text;
      }
      if (interim.trim()) this.onInterim?.(interim.trim());
      if (final.trim()) {
        this.onInterim?.('');
        this.onFinal?.(final.trim());
      }
    };

    rec.onerror = (event) => {
      const code = event?.error;
      if (code === 'no-speech' || code === 'aborted') return;
      if (code === 'not-allowed' || code === 'service-not-allowed') {
        this.active = false;
        this.onError?.('Mikrofon izni verilmedi. Adres çubuğundaki izinlerden mikrofona erişim ver.');
        return;
      }
      if (code === 'audio-capture') {
        this.active = false;
        this.onError?.('Mikrofon bulunamadı.');
        return;
      }
      if (code === 'network') {
        this.active = false;
        this.onError?.('Konuşma tanıma servisine ulaşılamadı. İnterneti kontrol et.');
        return;
      }
      if (code === 'language-not-supported') {
        this.active = false;
        this.onError?.('Seçilen dil bu tarayıcıda desteklenmiyor.');
        return;
      }
      this.onError?.(`Konuşma tanıma hatası: ${code}`);
    };

    rec.onend = () => {
      if (this.active && !this.paused) {
        this.scheduleRestart();
      } else if (!this.active) {
        this.onState?.('idle');
      }
    };

    this.rec = rec;
  }

  begin() {
    if (!this.rec) return;
    try {
      this.rec.lang = this.lang.bcp47;
      this.rec.start();
    } catch {
      this.scheduleRestart();
    }
  }

  scheduleRestart() {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      if (this.active && !this.paused) this.begin();
    }, 260);
  }

  pause() {
    this.paused = true;
    clearTimeout(this.timer);
    try {
      this.rec?.abort();
    } catch {
      /* yoksay */
    }
  }

  resume() {
    if (!this.active) return;
    this.paused = false;
    this.begin();
  }

  stop() {
    this.active = false;
    this.paused = false;
    clearTimeout(this.timer);
    try {
      this.rec?.stop();
    } catch {
      /* yoksay */
    }
    this.onState?.('idle');
  }

  abort() {
    this.active = false;
    this.paused = false;
    clearTimeout(this.timer);
    try {
      this.rec?.abort();
    } catch {
      /* yoksay */
    }
  }
}

export function stopSpeaking() {
  if (speechSynthesisSupported()) window.speechSynthesis.cancel();
}

export function speak(text, lang, { rate = 1 } = {}) {
  if (!speechSynthesisSupported() || !text) return Promise.resolve();
  const synth = window.speechSynthesis;
  synth.cancel();

  return new Promise((resolve) => {
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = lang.bcp47;
    utterance.rate = Math.min(1.6, Math.max(0.5, Number(rate) || 1));
    utterance.pitch = 1;

    const allVoices = voices.length ? voices : synth.getVoices();
    const base = lang.bcp47.split('-')[0].toLowerCase();
    const match = allVoices.find((voice) => voice.lang?.toLowerCase() === lang.bcp47.toLowerCase())
      || allVoices.find((voice) => voice.lang?.toLowerCase().startsWith(base));
    if (match) utterance.voice = match;

    let settled = false;
    const done = () => {
      if (settled) return;
      settled = true;
      clearTimeout(fallback);
      resolve();
    };
    const fallback = setTimeout(done, Math.min(30000, Math.max(5000, text.length * 90)));

    utterance.onend = done;
    utterance.onerror = done;
    synth.speak(utterance);
  });
}
