import {
  formatClock,
  formatDuration,
  isLocalEndpoint,
  normalizeEndpoint,
  renderMarkdownLite,
  sessionToMarkdown,
} from './core.js';
import { summarize, testConnection, translateText } from './ai.js';
import { LANGUAGES, getLanguage } from './languages.js';
import { demoSession } from './demo.js';
import {
  DEFAULT_SETTINGS,
  clearLocalData,
  loadSession,
  loadSettings,
  saveSession,
  saveSettings,
} from './store.js';
import {
  SpeechSession,
  primeVoices,
  speak,
  speechRecognitionSupported,
  speechSynthesisSupported,
  stopSpeaking,
} from './speech.js';

const $ = (selector, root = document) => root.querySelector(selector);

function uid() {
  try {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
      return crypto.randomUUID();
    }
  } catch {
    /* yoksay */
  }
  return `t-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}

function newSession() {
  return {
    id: uid(),
    startedAt: null,
    turns: [],
    summary: '',
  };
}

const state = {
  settings: loadSettings(),
  session: null,
  listening: null,
  recognition: null,
  speaking: false,
  draft: '',
  busy: 0,
  lastError: '',
  railOpen: false,
  summaryBusy: false,
  summaryController: null,
  langSide: 'a',
  renderFrame: 0,
  forceBottom: false,
};

state.session = state.settings.saveHistory ? (loadSession() ?? newSession()) : newSession();

function currentPair() {
  return {
    a: getLanguage(state.settings.langA),
    b: getLanguage(state.settings.langB),
  };
}

function needsKey() {
  if (String(state.settings.apiKey || '').trim()) return false;
  return !isLocalEndpoint(state.settings.baseUrl);
}

function icon(name) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('class', 'icon');
  svg.setAttribute('aria-hidden', 'true');
  const use = document.createElementNS('http://www.w3.org/2000/svg', 'use');
  use.setAttribute('href', `#i-${name}`);
  svg.append(use);
  return svg;
}

function toast(message, { type = 'info', duration = 3200 } = {}) {
  const stack = $('#toasts');
  const el = document.createElement('div');
  el.className = `toast${type === 'error' ? ' is-error' : ''}`;
  if (type === 'error') el.append(icon('alert'));
  const span = document.createElement('span');
  span.textContent = message;
  el.append(span);
  stack.append(el);
  setTimeout(() => {
    el.style.opacity = '0';
    el.style.transition = 'opacity .2s ease';
    setTimeout(() => el.remove(), 220);
  }, duration);
}

function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function describeError(error) {
  const message = error?.message || 'Bilinmeyen hata';
  return error?.hint ? `${message} — ${error.hint}` : message;
}

function persist() {
  saveSettings(state.settings);
  if (state.settings.saveHistory) saveSession(state.session);
  else saveSession(null);
}

/* ---------- rendering ---------- */

function scheduleRender(scroll = 'preserve') {
  if (scroll === 'bottom') state.forceBottom = true;
  if (state.renderFrame) return;
  state.renderFrame = requestAnimationFrame(() => {
    state.renderFrame = 0;
    render();
  });
}

function render({ scroll = 'preserve' } = {}) {
  applyRail();
  renderTranscript();
  renderLanguages();
  renderTalk();
  renderStatus();
  renderRail();
  renderSummary();

  const wrap = $('#transcriptWrap');
  const nearBottom = wrap.scrollHeight - wrap.scrollTop - wrap.clientHeight < 180;
  const shouldScroll = scroll === 'bottom' || state.forceBottom || nearBottom;
  state.forceBottom = false;
  if (shouldScroll) {
    requestAnimationFrame(() => {
      wrap.scrollTop = wrap.scrollHeight;
    });
  }
  updateClock();
}

function renderTranscript() {
  const turns = state.session.turns;
  $('#emptyState').hidden = turns.length > 0 || Boolean(state.draft);
  $('#sessionChip').hidden = !state.session.startedAt;
  $('#turnCount').textContent = `${turns.length} cümle`;

  const list = $('#turnList');
  list.replaceChildren(...turns.map(createTurnEl));

  const draftSlot = $('#draftSlot');
  const draft = state.listening ? createDraftEl() : null;
  draftSlot.replaceChildren(...(draft ? [draft] : []));
}

function createTurnEl(turn) {
  const article = document.createElement('article');
  article.className = `turn turn-${turn.side}${turn.pending ? ' is-pending' : ''}`;
  article.dataset.id = turn.id;

  const meta = document.createElement('div');
  meta.className = 'turn-meta';
  meta.append(
    span('turn-who', turn.side === 'a' ? 'Sen' : 'Karşı taraf'),
    span('turn-code', String(turn.from || '').toUpperCase()),
    span('turn-time', formatClock(turn.ts)),
  );
  if (turn.latency) meta.append(span('turn-latency', `${(turn.latency / 1000).toFixed(1)} sn`));

  const original = document.createElement('p');
  original.className = 'turn-original';
  original.dir = 'auto';
  original.textContent = turn.text;

  const translation = document.createElement('p');
  translation.className = 'turn-translation';
  translation.dir = 'auto';

  const incomplete = !turn.pending && !turn.error && !turn.translation;

  if (turn.error || incomplete) {
    translation.textContent = turn.translation || '—';
    if (!turn.translation) translation.classList.add('is-muted');
  } else if (turn.pending && !turn.translation) {
    translation.classList.add('is-muted');
    translation.append(createSpinner(), document.createTextNode(' çevriliyor'));
  } else {
    translation.textContent = turn.translation || '';
    if (turn.pending) translation.append(createCaret());
  }

  article.append(meta, original, translation);

  if (turn.error || incomplete) {
    const errorRow = document.createElement('div');
    errorRow.className = 'turn-error';
    const message = document.createElement('span');
    message.textContent = turn.error || 'Bu cümle çevrilmedi.';
    const retry = document.createElement('button');
    retry.type = 'button';
    retry.className = 'text-btn';
    retry.dataset.action = 'retry';
    retry.dataset.id = turn.id;
    retry.textContent = 'Yeniden dene';
    errorRow.append(message, retry);
    article.append(errorRow);
  }

  if (turn.translation) {
    const actions = document.createElement('div');
    actions.className = 'turn-actions';
    actions.append(
      actionButton('replay', turn.id, 'Sesli oku', 'play'),
      actionButton('copy', turn.id, 'Kopyala', 'copy'),
    );
    article.append(actions);
  }

  return article;
}

function actionButton(action, id, label, iconName) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'icon-btn';
  button.dataset.action = action;
  button.dataset.id = id;
  button.setAttribute('aria-label', label);
  button.title = label;
  button.append(icon(iconName));
  return button;
}

function createDraftEl() {
  const side = state.listening;
  const pair = currentPair();
  const from = side === 'a' ? pair.a : pair.b;

  const article = document.createElement('article');
  article.className = `turn turn-${side} turn-draft`;

  const meta = document.createElement('div');
  meta.className = 'turn-meta';
  meta.append(
    span('turn-who', 'Dinleniyor'),
    span('turn-code', from.code.toUpperCase()),
    createBars(),
  );

  const text = document.createElement('p');
  text.className = 'turn-translation';
  text.dir = 'auto';
  if (state.draft) {
    text.textContent = state.draft;
    text.append(createCaret());
  } else {
    text.classList.add('is-muted');
    text.textContent = 'Seni dinliyorum…';
  }

  article.append(meta, text);
  return article;
}

function span(className, text) {
  const el = document.createElement('span');
  el.className = className;
  el.textContent = text;
  return el;
}

function createSpinner() {
  const el = document.createElement('span');
  el.className = 'spinner';
  el.setAttribute('aria-hidden', 'true');
  return el;
}

function createCaret() {
  const el = document.createElement('span');
  el.className = 'caret';
  el.setAttribute('aria-hidden', 'true');
  return el;
}

function createBars() {
  const el = document.createElement('span');
  el.className = 'bars';
  el.setAttribute('aria-hidden', 'true');
  el.append(document.createElement('i'), document.createElement('i'), document.createElement('i'), document.createElement('i'), document.createElement('i'));
  return el;
}

function renderLanguages() {
  const { a, b } = currentPair();
  $('#langA .lang-name').textContent = a.name;
  $('#langA .lang-code').textContent = a.code.toUpperCase();
  $('#langB .lang-name').textContent = b.name;
  $('#langB .lang-code').textContent = b.code.toUpperCase();
  $('#langNote').textContent = `${a.name} → ${b.name} · iki yönlü`;
  $('#railPair').textContent = `${a.code.toUpperCase()} → ${b.code.toUpperCase()}`;

  const ttsButton = $('#btnTts');
  ttsButton.setAttribute('aria-pressed', String(Boolean(state.settings.ttsEnabled)));
  ttsButton.title = state.settings.ttsEnabled ? 'Çeviriyi sesli oku' : 'Sesli okuma kapalı';
  const use = ttsButton.querySelector('use');
  if (use) use.setAttribute('href', state.settings.ttsEnabled ? '#i-volume' : '#i-volume-off');
}

function renderTalk() {
  const pair = currentPair();
  const sides = { a: '#talkA', b: '#talkB' };

  for (const side of ['a', 'b']) {
    const button = $(sides[side]);
    const active = state.listening === side;
    const from = side === 'a' ? pair.a : pair.b;
    const to = side === 'a' ? pair.b : pair.a;

    button.classList.toggle('is-listening', active);
    button.setAttribute('aria-pressed', String(active));

    const label = button.querySelector('.talk-label');
    const sub = button.querySelector('.talk-sub');
    label.textContent = active ? 'Dinliyorum' : side === 'a' ? 'Sen konuş' : 'Karşı taraf';
    if (active) sub.textContent = state.speaking ? 'Seslendiriliyor…' : 'Bitirmek için bas';
    else sub.textContent = `${from.name} → ${to.name}`;

    const use = button.querySelector('.talk-icon use');
    if (use) use.setAttribute('href', active ? '#i-stop' : '#i-mic');
  }
}

function renderStatus() {
  const pill = $('#btnStatus');
  const text = $('#statusText');
  pill.classList.remove('is-ready', 'is-busy', 'is-error');

  if (state.busy > 0) {
    pill.classList.add('is-busy');
    text.textContent = 'Çeviriyor';
    pill.title = 'Çeviri sürüyor';
  } else if (state.lastError) {
    pill.classList.add('is-error');
    text.textContent = 'Hata';
    pill.title = state.lastError;
  } else if (needsKey()) {
    text.textContent = 'Anahtar yok';
    pill.title = 'API anahtarı gir';
  } else {
    pill.classList.add('is-ready');
    text.textContent = 'Hazır';
    pill.title = 'API bağlantısı hazır';
  }
}

function renderRail() {
  const turns = state.session.turns.length;
  $('#railTurns').textContent = String(turns);
  $('#railState').textContent = state.listening
    ? 'Dinliyor'
    : state.busy > 0
      ? 'Çeviriyor'
      : state.summaryBusy
        ? 'Özetliyor'
        : 'Hazır';

  const summaryButton = $('#btnSummary');
  summaryButton.disabled = turns === 0 || state.summaryBusy;
  summaryButton.textContent = state.summaryBusy
    ? 'Özetleniyor…'
    : state.session.summary
      ? 'Yenile'
      : 'Özet çıkar';
}

function renderSummary() {
  const body = $('#summaryBody');
  body.replaceChildren();
  const summary = state.session.summary || '';

  if (summary) {
    const wrapper = document.createElement('div');
    wrapper.innerHTML = renderMarkdownLite(summary);
    body.append(...wrapper.childNodes);
  } else if (state.summaryBusy) {
    const p = document.createElement('p');
    p.className = 'rail-empty';
    p.append(createSpinner(), document.createTextNode(' Özetleniyor…'));
    body.append(p);
  } else {
    const p = document.createElement('p');
    p.className = 'rail-empty';
    p.textContent = 'Konuşma ilerledikçe buradan tek tuşla Türkçe bir özet çıkarabilirsin.';
    body.append(p);
  }

  if (summary) {
    const actions = document.createElement('div');
    actions.className = 'summary-actions';
    const copy = document.createElement('button');
    copy.type = 'button';
    copy.className = 'text-btn';
    copy.dataset.copySummary = 'true';
    copy.append(icon('copy'), document.createTextNode('Kopyala'));
    actions.append(copy);
    body.append(actions);
  }
}

function updateClock() {
  const started = state.session.startedAt;
  const label = started ? formatDuration(Date.now() - started) : '00:00';
  $('#sessionTimer').textContent = label;
  $('#railTimer').textContent = label;
}

/* ---------- rail ---------- */

function applyRail() {
  const rail = $('#rail');
  rail.classList.toggle('is-open', state.railOpen);
  rail.classList.toggle('is-closed', !state.railOpen);
  $('#btnRail').setAttribute('aria-pressed', String(state.railOpen));

  const mobile = window.matchMedia('(max-width: 1099px)').matches;
  $('#railBackdrop').classList.toggle('is-visible', state.railOpen && mobile);
}

function setRail(open) {
  state.railOpen = open;
  applyRail();
}

/* ---------- conversation ---------- */

function addTurn(side, text, from, to) {
  const turn = {
    id: uid(),
    side,
    from: from.code,
    to: to.code,
    text,
    translation: '',
    ts: Date.now(),
    latency: 0,
    pending: true,
  };
  state.session.turns.push(turn);
  if (!state.session.startedAt) state.session.startedAt = turn.ts;
  persist();
  scheduleRender('bottom');
  return turn;
}

async function translateTurn(turn) {
  const from = getLanguage(turn.from);
  const to = getLanguage(turn.to);
  const controller = new AbortController();
  turn.controller = controller;
  state.busy += 1;
  state.lastError = '';
  renderStatus();
  renderRail();

  const started = performance.now();
  let spoke = false;

  try {
    const result = await translateText({
      settings: state.settings,
      text: turn.text,
      from,
      to,
      signal: controller.signal,
      onDelta: (partial) => {
        turn.translation = partial;
        scheduleRender();
      },
    });

    turn.translation = result;
    turn.latency = Math.round(performance.now() - started);
    turn.pending = false;
    delete turn.error;

    if (state.settings.ttsEnabled && turn.translation.trim()) {
      spoke = true;
      await speakTurn(turn);
    }
  } catch (error) {
    if (error?.name !== 'AbortError') {
      turn.pending = false;
      turn.error = describeError(error);
      state.lastError = turn.error;
    }
  } finally {
    state.busy = Math.max(0, state.busy - 1);
    persist();
    scheduleRender();
    if (!spoke && state.listening && state.recognition) {
      state.recognition.resume();
    }
  }
}

async function speakTurn(turn) {
  const shouldResume = Boolean(state.listening && state.recognition);
  if (shouldResume) state.recognition.pause();

  if (!speechSynthesisSupported() || !turn.translation) {
    if (shouldResume) state.recognition.resume();
    return;
  }

  state.speaking = true;
  renderTalk();
  try {
    await speak(turn.translation, getLanguage(turn.to), { rate: state.settings.ttsRate });
  } finally {
    state.speaking = false;
    renderTalk();
  }

  if (shouldResume && state.listening && state.recognition) {
    await delay(360);
    if (state.listening && state.recognition) state.recognition.resume();
  }
}

function startListening(side) {
  if (!speechRecognitionSupported()) {
    toast('Bu tarayıcı konuşma tanımayı desteklemiyor. Chrome veya Edge dene.', { type: 'error', duration: 5000 });
    return;
  }
  if (!state.settings.baseUrl || !state.settings.model) {
    toast('Önce AI servisini ayarla', { type: 'error' });
    openSettings();
    return;
  }
  if (needsKey()) {
    toast('Çeviri için API anahtarı gerekli', { type: 'error' });
    openSettings();
    return;
  }

  stopSpeaking();
  state.speaking = false;
  state.recognition?.abort();
  state.lastError = '';
  state.draft = '';
  state.listening = side;

  const pair = currentPair();
  const lang = side === 'a' ? pair.a : pair.b;

  state.recognition = new SpeechSession({
    lang,
    onInterim: (text) => {
      state.draft = text;
      scheduleRender();
    },
    onFinal: (text) => {
      const current = state.listening;
      if (!current) return;
      state.draft = '';
      state.recognition?.pause();
      const currentPairValue = currentPair();
      const from = current === 'a' ? currentPairValue.a : currentPairValue.b;
      const to = current === 'a' ? currentPairValue.b : currentPairValue.a;
      const turn = addTurn(current, text, from, to);
      translateTurn(turn);
    },
    onError: (message) => {
      toast(message, { type: 'error', duration: 5000 });
      stopListening();
    },
    onState: () => {},
  });

  state.recognition.start();
  render();
}

function stopListening() {
  if (state.recognition) {
    state.recognition.stop();
    state.recognition = null;
  }
  state.listening = null;
  state.draft = '';
  state.speaking = false;
  stopSpeaking();
  render();
}

function toggleTalk(side) {
  if (state.listening === side) {
    stopListening();
    return;
  }
  if (state.listening) stopListening();
  startListening(side);
}

function retryTurn(turn) {
  if (turn.pending) return;
  turn.error = '';
  turn.pending = true;
  turn.translation = '';
  translateTurn(turn);
  scheduleRender();
}

function replayTurn(turn) {
  if (!turn.translation) return;
  speakTurn(turn);
}

/* ---------- summary + export ---------- */

async function generateSummary() {
  if (state.summaryBusy) return;
  if (!state.session.turns.length) {
    toast('Önce bir konuşma başlat');
    return;
  }
  if (needsKey()) {
    toast('Özet için API anahtarı gerekli', { type: 'error' });
    openSettings();
    return;
  }

  state.summaryBusy = true;
  state.summaryController = new AbortController();
  renderRail();
  renderSummary();

  const pair = currentPair();
  try {
    const summary = await summarize({
      settings: state.settings,
      turns: state.session.turns,
      langA: pair.a,
      langB: pair.b,
      signal: state.summaryController.signal,
      onDelta: (partial) => {
        state.session.summary = partial;
        renderSummary();
      },
    });
    state.session.summary = summary;
    persist();
    toast('Özet hazır');
  } catch (error) {
    if (error?.name !== 'AbortError') {
      state.lastError = describeError(error);
      toast(state.lastError, { type: 'error', duration: 5000 });
    }
  } finally {
    state.summaryBusy = false;
    state.summaryController = null;
    renderRail();
    renderSummary();
  }
}

function exportMarkdown() {
  if (!state.session.turns.length) {
    toast('Dışa aktarılacak görüşme yok');
    return;
  }
  const pair = currentPair();
  const markdown = sessionToMarkdown(state.session, { langA: pair.a, langB: pair.b });
  const blob = new Blob([markdown], { type: 'text/markdown;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  const stamp = new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-');
  link.href = url;
  link.download = `translater-${stamp}.md`;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
  toast('Markdown indirildi');
}

function resetSession() {
  if (state.session.turns.length) {
    const ok = window.confirm('Bu görüşme kapatılsın mı? Dökümü indirmediysen kaybolur.');
    if (!ok) return;
  }
  for (const turn of state.session.turns) turn.controller?.abort();
  state.summaryController?.abort();
  state.summaryBusy = false;
  stopListening();
  state.session = newSession();
  state.lastError = '';
  persist();
  render({ scroll: 'bottom' });
  toast('Yeni görüşme');
}

function loadDemo() {
  if (state.session.turns.length) {
    const ok = window.confirm('Mevcut görüşmenin yerine örnek yüklensin mi?');
    if (!ok) return;
  }
  stopListening();
  state.session = demoSession();
  state.lastError = '';
  persist();
  render({ scroll: 'bottom' });
  toast('Örnek görüşme yüklendi');
}

/* ---------- settings ---------- */

function openSettings() {
  syncSettingsForm();
  $('#testResult').textContent = '';
  $('#testResult').className = 'test-result';
  $('#settingsDialog').showModal();
}

function syncSettingsForm() {
  const settings = state.settings;
  $('#setBaseUrl').value = settings.baseUrl;
  $('#setApiKey').value = settings.apiKey;
  $('#setApiKey').type = 'password';
  const keyToggle = $('#btnToggleKey');
  keyToggle.setAttribute('aria-label', 'Anahtarı göster');
  keyToggle.querySelector('use')?.setAttribute('href', '#i-eye');
  $('#setModel').value = settings.model;
  $('#setTemperature').value = String(settings.temperature);
  $('#tempOut').textContent = Number(settings.temperature).toFixed(1);
  $('#setStoreKey').checked = Boolean(settings.storeKey);
  $('#setTts').checked = Boolean(settings.ttsEnabled);
  $('#setSaveHistory').checked = Boolean(settings.saveHistory);
  $('#setRate').value = String(settings.ttsRate);
  $('#rateOut').textContent = Number(settings.ttsRate).toFixed(1);
}

function saveSettingsFromForm(event) {
  event.preventDefault();
  const baseUrl = $('#setBaseUrl').value.trim();
  const model = $('#setModel').value.trim();

  if (!baseUrl) {
    toast('Base URL gerekli', { type: 'error' });
    $('#setBaseUrl').focus();
    return;
  }
  if (!model) {
    toast('Model adı gerekli', { type: 'error' });
    $('#setModel').focus();
    return;
  }
  try {
    normalizeEndpoint(baseUrl);
  } catch (error) {
    toast(error.message, { type: 'error' });
    $('#setBaseUrl').focus();
    return;
  }

  const next = {
    ...state.settings,
    baseUrl,
    apiKey: $('#setApiKey').value.trim(),
    model,
    temperature: Number($('#setTemperature').value),
    storeKey: $('#setStoreKey').checked,
    ttsEnabled: $('#setTts').checked,
    saveHistory: $('#setSaveHistory').checked,
    ttsRate: Number($('#setRate').value),
  };

  state.settings = next;
  state.lastError = '';
  if (!next.saveHistory) saveSession(null);
  persist();
  $('#settingsDialog').close();
  render();
  toast(next.storeKey ? 'Ayarlar kaydedildi' : 'Ayarlar kaydedildi; anahtar yalnızca bu oturumda tutulacak');
}

async function runConnectionTest() {
  const baseUrl = $('#setBaseUrl').value.trim();
  const model = $('#setModel').value.trim();
  const apiKey = $('#setApiKey').value.trim();
  const result = $('#testResult');
  const button = $('#btnTest');

  if (!baseUrl || !model) {
    result.textContent = 'Base URL ve model gerekli';
    result.className = 'test-result is-err';
    return;
  }
  try {
    normalizeEndpoint(baseUrl);
  } catch (error) {
    result.textContent = error.message;
    result.className = 'test-result is-err';
    return;
  }

  button.disabled = true;
  result.textContent = 'Test ediliyor…';
  result.className = 'test-result';

  try {
    const ms = await testConnection({
      ...state.settings,
      baseUrl,
      model,
      apiKey,
      temperature: Number($('#setTemperature').value),
    });
    result.textContent = `Bağlı · ${ms} ms`;
    result.className = 'test-result is-ok';
  } catch (error) {
    result.textContent = describeError(error);
    result.className = 'test-result is-err';
  } finally {
    button.disabled = false;
  }
}

/* ---------- language picker ---------- */

function openLanguagePicker(side) {
  state.langSide = side;
  $('#langTitle').textContent = side === 'a' ? 'Senin dilin' : 'Karşı tarafın dili';
  $('#langSearch').value = '';
  renderLanguageList();
  $('#langDialog').showModal();
  setTimeout(() => $('#langSearch').focus(), 30);
}

function renderLanguageList() {
  const query = $('#langSearch').value.trim().toLocaleLowerCase('tr');
  const selected = state.langSide === 'a' ? state.settings.langA : state.settings.langB;
  const list = $('#langList');
  list.replaceChildren();

  const filtered = LANGUAGES.filter((language) => {
    if (!query) return true;
    return language.name.toLocaleLowerCase('tr').includes(query)
      || language.en.toLowerCase().includes(query)
      || language.tr.toLocaleLowerCase('tr').includes(query)
      || language.code.includes(query);
  });

  if (!filtered.length) {
    const empty = document.createElement('p');
    empty.className = 'lang-empty';
    empty.textContent = 'Eşleşen dil bulunamadı.';
    list.append(empty);
    return;
  }

  for (const language of filtered) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = `lang-item${language.code === selected ? ' is-selected' : ''}`;
    button.setAttribute('role', 'option');
    button.setAttribute('aria-selected', String(language.code === selected));
    button.title = `${language.tr} · ${language.en}`;

    const code = span('lang-item-code', language.code.toUpperCase());
    const name = span('lang-item-name', language.name);
    name.dir = 'auto';
    button.append(code, name);
    if (language.code === selected) button.append(icon('check'));

    button.addEventListener('click', () => chooseLanguage(state.langSide, language.code));
    list.append(button);
  }
}

function chooseLanguage(side, code) {
  if (state.listening) stopListening();
  if (side === 'a') state.settings.langA = code;
  else state.settings.langB = code;
  persist();
  $('#langDialog').close();
  render();
  if (state.settings.langA === state.settings.langB) {
    toast('İki taraf için aynı dili seçtin');
  }
}

function swapLanguages() {
  if (state.listening) stopListening();
  const { langA, langB } = state.settings;
  state.settings.langA = langB;
  state.settings.langB = langA;
  persist();
  render();
}

/* ---------- typing ---------- */

function toggleTypebar(force) {
  const bar = $('#typebar');
  const open = typeof force === 'boolean' ? force : bar.hidden;
  bar.hidden = !open;
  if (open) setTimeout(() => $('#typeInput').focus(), 20);
}

function submitTyped(event) {
  event.preventDefault();
  const input = $('#typeInput');
  const text = input.value.trim();
  if (!text) return;

  const side = $('#typeSide').value === 'b' ? 'b' : 'a';
  const pair = currentPair();
  const from = side === 'a' ? pair.a : pair.b;
  const to = side === 'a' ? pair.b : pair.a;

  input.value = '';
  const turn = addTurn(side, text, from, to);
  translateTurn(turn);
  input.focus();
  render({ scroll: 'bottom' });
}

/* ---------- events ---------- */

function bindEvents() {
  $('#btnSettings').addEventListener('click', openSettings);
  $('#btnStatus').addEventListener('click', openSettings);
  $('#settingsForm').addEventListener('submit', saveSettingsFromForm);
  $('#btnTest').addEventListener('click', runConnectionTest);

  $('#btnToggleKey').addEventListener('click', () => {
    const input = $('#setApiKey');
    const showing = input.type === 'text';
    input.type = showing ? 'password' : 'text';
    const button = $('#btnToggleKey');
    button.setAttribute('aria-label', showing ? 'Anahtarı göster' : 'Anahtarı gizle');
    button.querySelector('use')?.setAttribute('href', showing ? '#i-eye' : '#i-eye-off');
  });

  $('#btnClearData').addEventListener('click', () => {
    const ok = window.confirm('Tüm yerel veriler silinsin mi? Bu işlem geri alınamaz.');
    if (!ok) return;
    state.session.turns.forEach((turn) => turn.controller?.abort());
    state.summaryController?.abort();
    stopListening();
    clearLocalData();
    state.settings = { ...DEFAULT_SETTINGS };
    state.session = newSession();
    state.lastError = '';
    state.summaryBusy = false;
    $('#settingsDialog').close();
    syncSettingsForm();
    render();
    toast('Yerel veriler silindi');
  });

  $('#setTemperature').addEventListener('input', (event) => {
    $('#tempOut').textContent = Number(event.target.value).toFixed(1);
  });
  $('#setRate').addEventListener('input', (event) => {
    $('#rateOut').textContent = Number(event.target.value).toFixed(1);
  });

  $('#btnRail').addEventListener('click', () => setRail(!state.railOpen));
  $('#btnRailClose').addEventListener('click', () => setRail(false));
  $('#railBackdrop').addEventListener('click', () => setRail(false));
  window.addEventListener('resize', applyRail);

  $('#btnTts').addEventListener('click', () => {
    state.settings.ttsEnabled = !state.settings.ttsEnabled;
    if (!state.settings.ttsEnabled) {
      stopSpeaking();
      state.speaking = false;
    }
    persist();
    render();
  });

  $('#langA').addEventListener('click', () => openLanguagePicker('a'));
  $('#langB').addEventListener('click', () => openLanguagePicker('b'));
  $('#btnSwap').addEventListener('click', swapLanguages);
  $('#langSearch').addEventListener('input', renderLanguageList);

  $('#talkA').addEventListener('click', () => toggleTalk('a'));
  $('#talkB').addEventListener('click', () => toggleTalk('b'));

  $('#btnType').addEventListener('click', () => toggleTypebar());
  $('#btnTypeClose').addEventListener('click', () => toggleTypebar(false));
  $('#typebar').addEventListener('submit', submitTyped);

  $('#btnNew').addEventListener('click', resetSession);
  $('#btnExport').addEventListener('click', exportMarkdown);
  $('#btnSummary').addEventListener('click', generateSummary);
  $('#btnStartA').addEventListener('click', () => startListening('a'));
  $('#btnDemo').addEventListener('click', loadDemo);

  $('#turnList').addEventListener('click', (event) => {
    const button = event.target.closest('[data-action]');
    if (!button) return;
    const turn = state.session.turns.find((item) => item.id === button.dataset.id);
    if (!turn) return;
    if (button.dataset.action === 'retry') retryTurn(turn);
    if (button.dataset.action === 'replay') replayTurn(turn);
    if (button.dataset.action === 'copy') copyText(turn.translation);
  });

  $('#summaryBody').addEventListener('click', (event) => {
    if (event.target.closest('[data-copy-summary]')) copyText(state.session.summary);
  });

  for (const button of document.querySelectorAll('[data-close]')) {
    button.addEventListener('click', () => button.closest('dialog')?.close());
  }

  for (const dialog of document.querySelectorAll('dialog')) {
    dialog.addEventListener('click', (event) => {
      if (event.target === dialog) dialog.close();
    });
  }

  document.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape') return;
    if (state.listening) stopListening();
    if (state.railOpen && window.matchMedia('(max-width: 1099px)').matches) setRail(false);
  });

  document.addEventListener('visibilitychange', () => {
    if (document.hidden) stopSpeaking();
  });
}

async function copyText(text) {
  if (!text) return;
  try {
    await navigator.clipboard.writeText(text);
    toast('Panoya kopyalandı');
  } catch {
    const area = document.createElement('textarea');
    area.value = text;
    area.style.position = 'fixed';
    area.style.opacity = '0';
    document.body.append(area);
    area.select();
    try {
      document.execCommand('copy');
      toast('Panoya kopyalandı');
    } catch {
      toast('Kopyalanamadı', { type: 'error' });
    }
    area.remove();
  }
}

function showSupportNotice() {
  const notice = $('#supportNotice');
  const text = $('#supportNoticeText');
  if (!speechRecognitionSupported()) {
    text.textContent = 'Bu tarayıcı konuşma tanımayı desteklemiyor. Chrome veya Edge kullanabilir; dilersen yazarak da çevirebilirsin.';
  } else if (!window.isSecureContext) {
    text.textContent = 'Mikrofon erişimi için sayfanın localhost veya https üzerinden açılması gerekir.';
  } else {
    return;
  }
  notice.hidden = false;
}

function init() {
  primeVoices();
  bindEvents();
  syncSettingsForm();
  state.railOpen = window.matchMedia('(min-width: 1100px)').matches;
  applyRail();
  render({ scroll: 'bottom' });
  updateClock();
  setInterval(updateClock, 1000);
  showSupportNotice();
}

init();
