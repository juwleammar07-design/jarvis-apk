// J.A.R.V.I.S. Mark VII — Main Application Controller
import { hudAudio } from './audio.js';
import { ArcReactor } from './reactor.js';
import { VoiceEngine } from './voice.js';
import { callGemini, fetchWeather, processCommand } from './brain.js';

const STORAGE_KEY = 'jarvis_mk7_state_v1';

const DEFAULT_STATE = {
  settings: {
    userTitle: 'Sir',
    theme: 'cyan',
    apiKey: '',
    model: 'gemini-helium',
    voiceLang: 'en-IN',
    speechRate: 1.05,
    autoSpeak: true,
    sfx: true,
    wakeWord: false,
  },
  tasks: [],
  memories: [],
  timers: [],
  logs: [],
  previousInteractionId: null,
};

function loadState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return structuredClone(DEFAULT_STATE);
    const parsed = JSON.parse(raw);
    return {
      ...structuredClone(DEFAULT_STATE),
      ...parsed,
      settings: { ...DEFAULT_STATE.settings, ...(parsed.settings || {}) },
      tasks: Array.isArray(parsed.tasks) ? parsed.tasks : [],
      memories: Array.isArray(parsed.memories) ? parsed.memories : [],
      timers: Array.isArray(parsed.timers) ? parsed.timers : [],
      logs: Array.isArray(parsed.logs) ? parsed.logs : [],
    };
  } catch {
    return structuredClone(DEFAULT_STATE);
  }
}

const state = loadState();
let deferredInstallPrompt = null;
let batteryObj = null;
let toastTimer = null;
let lastReplyText = '';

function saveState() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Storage quota fallback
  }
}

const $ = (id) => document.getElementById(id);

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function showToast(msg, ms = 2600) {
  const el = $('toast');
  el.textContent = msg;
  el.classList.remove('hidden');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.add('hidden'), ms);
}

// ---------- Arc Reactor & Voice Setup ----------
const reactor = new ArcReactor($('reactorCanvas'));
reactor.setTheme(state.settings.theme);
reactor.start();

function setHudState(mode) {
  reactor.setState(mode);
  const label = $('reactorStateLabel');
  const dot = $('headerStatusDot');
  const hint = $('reactorHint');
  const micBtn = $('micBtn');

  label.className = `state-pill state-${mode}`;
  dot.className = `status-dot ${mode}`;

  if (mode === 'listening') {
    label.textContent = 'LISTENING';
    hint.textContent = 'TAP TO STOP';
    micBtn.classList.add('active');
  } else if (mode === 'thinking') {
    label.textContent = 'PROCESSING';
    hint.textContent = 'ANALYZING...';
    micBtn.classList.remove('active');
  } else if (mode === 'speaking') {
    label.textContent = 'SPEAKING';
    hint.textContent = 'TAP TO INTERRUPT';
    micBtn.classList.remove('active');
  } else {
    label.textContent = 'STANDBY';
    hint.textContent = 'TAP TO SPEAK';
    micBtn.classList.remove('active');
  }
}

const voice = new VoiceEngine({
  onTranscript: (text) => {
    hudAudio.listenStop();
    handleUserCommand(text);
  },
  onInterim: (text) => {
    const el = $('liveTranscript');
    if (text) {
      el.textContent = text;
      el.classList.remove('hidden');
    } else {
      el.classList.add('hidden');
    }
  },
  onListeningChange: (active, kind) => {
    if (active && kind === 'command') {
      setHudState('listening');
    } else if (!voice.isSpeaking) {
      setHudState('standby');
    }
  },
  onSpeakingChange: (speaking) => {
    setHudState(speaking ? 'speaking' : 'standby');
  },
  onLevel: (level) => {
    reactor.setAudioLevel(level);
  },
  onError: (msg) => {
    hudAudio.error();
    showToast(msg, 3600);
    syncSettingsUI();
  },
});

// ---------- Theme & Mode Sync ----------
function applyTheme(theme) {
  const valid = ['cyan', 'amber', 'crimson'].includes(theme) ? theme : 'cyan';
  state.settings.theme = valid;
  document.documentElement.setAttribute('data-theme', valid);
  reactor.setTheme(valid);
  document.querySelectorAll('.theme-swatch').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.setTheme === valid);
  });
  saveState();
}

function updateModeBadges() {
  const hasKey = Boolean(state.settings.apiKey.trim());
  $('modeBadge').textContent = hasKey ? `MK-VII // ${state.settings.model.toUpperCase()}` : 'MK-VII // LOCAL CORE';
  const tag = $('brainStatusTag');
  tag.textContent = hasKey ? 'GEMINI LIVE' : 'LOCAL';
  tag.classList.toggle('ok', hasKey);
  $('wakeWordBadge').classList.toggle('hidden', !state.settings.wakeWord);
}

// ---------- Boot Sequence ----------
function runBootSequence() {
  const bootScreen = $('bootScreen');
  const bar = $('bootBar');
  const status = $('bootStatus');
  const skip = $('bootSkip');

  const steps = [
    { pct: 24, msg: 'CALIBRATING ARC REACTOR...' },
    { pct: 56, msg: 'LOADING NEURAL INTERFACE...' },
    { pct: 84, msg: 'SYNCING VOICE & TELEMETRY...' },
    { pct: 100, msg: `J.A.R.V.I.S. ONLINE — WELCOME, ${state.settings.userTitle.toUpperCase()}.` },
  ];

  let finished = false;
  const finish = () => {
    if (finished) return;
    finished = true;
    hudAudio.ensureContext();
    hudAudio.boot();
    bootScreen.classList.add('fade-out');
    setTimeout(() => bootScreen.classList.add('hidden'), 460);
    if (state.settings.wakeWord) voice.startWakeLoop();
    const params = new URLSearchParams(window.location.search);
    if (params.get('tab')) switchTab(params.get('tab'));
    if (params.get('action') === 'listen') {
      setTimeout(() => toggleVoice(), 450);
    }
  };

  let idx = 0;
  const advance = () => {
    if (finished) return;
    if (idx >= steps.length) {
      finish();
      return;
    }
    bar.style.width = `${steps[idx].pct}%`;
    status.textContent = steps[idx].msg;
    idx++;
    setTimeout(advance, 320);
  };
  setTimeout(advance, 120);

  skip.addEventListener('click', finish);
  bootScreen.addEventListener('click', (e) => {
    if (e.target === bootScreen || e.target.closest('.boot-inner')) finish();
  });
}

// ---------- Navigation Tabs ----------
function switchTab(tab) {
  const allowed = ['core', 'log', 'ops', 'sys'];
  const target = allowed.includes(tab) ? tab : 'core';
  document.querySelectorAll('.nav-btn').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.tab === target);
  });
  document.querySelectorAll('.hud-view').forEach((view) => {
    view.classList.toggle('active', view.id === `view-${target}`);
  });
  if (target === 'core') reactor.resize();
  if (target === 'sys') renderDiagnostics();
  hudAudio.tap();
}

// ---------- Core Command Flow ----------
function addLog(role, text, source = '') {
  state.logs.push({
    id: Date.now() + Math.random(),
    role,
    text,
    source,
    ts: new Date().toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', hour12: true }),
  });
  if (state.logs.length > 80) state.logs = state.logs.slice(-80);
  saveState();
  renderLogs();
}

function renderReply({ text, source = 'LOCAL', links = [] }) {
  lastReplyText = text;
  $('responseSpeaker').textContent = source === 'GEMINI' ? 'J.A.R.V.I.S. // GEMINI' : `J.A.R.V.I.S. // ${source}`;
  $('responseText').textContent = text;

  const extras = $('responseExtras');
  extras.innerHTML = '';
  for (const link of links) {
    const a = document.createElement('a');
    a.className = 'action-link';
    a.href = link.href;
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
    a.textContent = `${link.label} ↗`;
    extras.appendChild(a);
  }
}

async function handleUserCommand(rawText) {
  const text = rawText.trim();
  if (!text) return;

  switchTab('core');
  voice.stopSpeaking();
  addLog('user', text);
  setHudState('thinking');
  hudAudio.thinking();
  $('responseSpeaker').textContent = 'J.A.R.V.I.S. // PROCESSING';
  $('responseText').textContent = 'Analyzing request...';
  $('responseExtras').innerHTML = '';

  const ctx = {
    settings: state.settings,
    tasks: state.tasks,
    memories: state.memories,
    previousInteractionId: state.previousInteractionId,
    setPreviousInteractionId: (id) => {
      state.previousInteractionId = id;
      saveState();
    },
    setTheme: (theme) => applyTheme(theme),
    addTask: (t) => addTask(t),
    addMemory: (m) => addMemory(m),
    addTimer: (sec, label) => addTimer(sec, label),
    updateWeatherBadge: (w) => {
      $('weatherText').textContent = `${w.temp}°C`;
    },
    getBatterySummary: () => getBatterySummary(),
  };

  try {
    const result = await processCommand(text, ctx);
    renderReply(result);
    addLog('jarvis', result.text, result.source);
    hudAudio.reply();
    if (state.settings.autoSpeak) {
      voice.speak(result.text);
    } else {
      setHudState('standby');
    }
  } catch (err) {
    const msg = `Error processing command, ${state.settings.userTitle}: ${err.message}`;
    renderReply({ text: msg, source: 'ERROR' });
    hudAudio.error();
    setHudState('standby');
  }
}

function toggleVoice() {
  hudAudio.ensureContext();
  if (voice.isSpeaking) {
    voice.stopSpeaking();
    hudAudio.tap();
    return;
  }
  if (voice.isListening && voice.isCommandSession) {
    voice.stopListening();
    hudAudio.listenStop();
    return;
  }
  hudAudio.listenStart();
  voice.startCommandListening();
}

// ---------- Timers, Tasks & Memories ----------
function addTimer(durationSec, label = 'Timer') {
  state.timers.push({
    id: String(Date.now() + Math.random()),
    label: label || 'Timer',
    endAt: Date.now() + durationSec * 1000,
  });
  saveState();
  renderTimers();
}

function removeTimer(id) {
  state.timers = state.timers.filter((t) => t.id !== id);
  saveState();
  renderTimers();
}

function formatRemaining(ms) {
  const totalSec = Math.max(0, Math.ceil(ms / 1000));
  const h = Math.floor(totalSec / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  const s = totalSec % 60;
  if (h > 0) return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

function tickTimers() {
  const now = Date.now();
  const expired = state.timers.filter((t) => t.endAt <= now);
  if (expired.length) {
    state.timers = state.timers.filter((t) => t.endAt > now);
    saveState();
    for (const t of expired) {
      const msg = `Timer complete, ${state.settings.userTitle}! "${t.label}" khatam ho gaya hai.`;
      hudAudio.alarm();
      if (navigator.vibrate) navigator.vibrate([250, 120, 250, 120, 400]);
      showToast(`⏰ ${t.label} COMPLETE!`, 5000);
      renderReply({ text: msg, source: 'ALARM' });
      addLog('jarvis', msg, 'ALARM');
      voice.speak(msg, { force: true });
    }
  }
  renderTimers();
}

function renderTimers() {
  const list = $('timerList');
  $('timerCountBadge').textContent = String(state.timers.length);

  if (!state.timers.length) {
    list.innerHTML = '<div class="empty-note">Koi active timer nahi hai.</div>';
    $('activeTimerStrip').classList.add('hidden');
    return;
  }

  const sorted = [...state.timers].sort((a, b) => a.endAt - b.endAt);
  const soonest = sorted[0];
  $('activeTimerStrip').classList.remove('hidden');
  $('activeTimerLabel').textContent = soonest.label.toUpperCase();
  $('activeTimerCountdown').textContent = formatRemaining(soonest.endAt - Date.now());
  $('cancelTimerBtn').onclick = () => removeTimer(soonest.id);

  list.innerHTML = sorted
    .map(
      (t) => `
      <div class="stack-item">
        <span class="timer-dot"></span>
        <span class="stack-text">${escapeHtml(t.label)}</span>
        <strong class="mono-dim" style="color:var(--accent-hot);font-size:13px;">${formatRemaining(t.endAt - Date.now())}</strong>
        <button class="icon-btn-sm" data-del-timer="${escapeHtml(t.id)}" type="button" aria-label="Delete timer">✕</button>
      </div>`
    )
    .join('');

  list.querySelectorAll('[data-del-timer]').forEach((btn) => {
    btn.addEventListener('click', () => removeTimer(btn.dataset.delTimer));
  });
}

function addTask(text) {
  const cleaned = text.trim();
  if (!cleaned) return;
  state.tasks.unshift({ id: String(Date.now() + Math.random()), text: cleaned, done: false });
  saveState();
  renderTasks();
}

function renderTasks() {
  const list = $('taskList');
  const openCount = state.tasks.filter((t) => !t.done).length;
  $('taskCountBadge').textContent = `${openCount} open`;

  if (!state.tasks.length) {
    list.innerHTML = '<div class="empty-note">No tasks yet. Upar add karein ya voice se bole "Remind me to..."</div>';
    return;
  }

  list.innerHTML = state.tasks
    .map(
      (t) => `
      <div class="stack-item ${t.done ? 'done' : ''}">
        <input type="checkbox" class="stack-check" data-toggle-task="${escapeHtml(t.id)}" ${t.done ? 'checked' : ''} />
        <span class="stack-text">${escapeHtml(t.text)}</span>
        <button class="icon-btn-sm" data-del-task="${escapeHtml(t.id)}" type="button" aria-label="Delete task">✕</button>
      </div>`
    )
    .join('');

  list.querySelectorAll('[data-toggle-task]').forEach((cb) => {
    cb.addEventListener('change', () => {
      const task = state.tasks.find((x) => x.id === cb.dataset.toggleTask);
      if (task) task.done = cb.checked;
      saveState();
      renderTasks();
      hudAudio.tap();
    });
  });
  list.querySelectorAll('[data-del-task]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.tasks = state.tasks.filter((x) => x.id !== btn.dataset.delTask);
      saveState();
      renderTasks();
    });
  });
}

function addMemory(text) {
  const cleaned = text.trim();
  if (!cleaned) return;
  state.memories.unshift({ id: String(Date.now() + Math.random()), text: cleaned });
  saveState();
  renderMemories();
}

function renderMemories() {
  const list = $('memoryList');
  $('memoryCountBadge').textContent = String(state.memories.length);

  if (!state.memories.length) {
    list.innerHTML = '<div class="empty-note">Memory Bank empty. Voice me "Yaad rakhna..." bol kar save karein.</div>';
    return;
  }

  list.innerHTML = state.memories
    .map(
      (m) => `
      <div class="stack-item">
        <span class="stack-text">◆ ${escapeHtml(m.text)}</span>
        <button class="icon-btn-sm" data-del-mem="${escapeHtml(m.id)}" type="button" aria-label="Delete memory">✕</button>
      </div>`
    )
    .join('');

  list.querySelectorAll('[data-del-mem]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.memories = state.memories.filter((x) => x.id !== btn.dataset.delMem);
      saveState();
      renderMemories();
    });
  });
}

function renderLogs() {
  const list = $('logList');
  if (!state.logs.length) {
    list.innerHTML = '<div class="empty-note">Mission log abhi khaali hai. JARVIS se koi bhi command puchhein!</div>';
    return;
  }
  list.innerHTML = [...state.logs]
    .reverse()
    .map(
      (item) => `
      <div class="log-item ${item.role === 'user' ? 'user' : 'jarvis'}">
        <div class="log-head">
          <span>${item.role === 'user' ? escapeHtml(state.settings.userTitle.toUpperCase()) : `J.A.R.V.I.S.${item.source ? ' // ' + escapeHtml(item.source) : ''}`}</span>
          <span>${escapeHtml(item.ts)}</span>
        </div>
        <div class="log-body">${escapeHtml(item.text)}</div>
      </div>`
    )
    .join('');
}

// ---------- Telemetry (Clock, Battery, Weather, Diagnostics) ----------
function updateClock() {
  $('clockText').textContent = new Date().toLocaleTimeString('en-IN', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
}

async function initBattery() {
  if (!navigator.getBattery) {
    $('batteryText').textContent = 'AC/NA';
    return;
  }
  try {
    batteryObj = await navigator.getBattery();
    const update = () => {
      const pct = Math.round(batteryObj.level * 100);
      $('batteryText').textContent = `${batteryObj.charging ? '⚡' : ''}${pct}%`;
    };
    update();
    batteryObj.addEventListener('levelchange', update);
    batteryObj.addEventListener('chargingchange', update);
  } catch {
    $('batteryText').textContent = 'N/A';
  }
}

async function getBatterySummary() {
  if (!batteryObj && navigator.getBattery) {
    try {
      batteryObj = await navigator.getBattery();
    } catch {
      // ignore
    }
  }
  if (!batteryObj) return 'Unavailable on this browser';
  const pct = Math.round(batteryObj.level * 100);
  return `${pct}% (${batteryObj.charging ? 'Charging' : 'Discharging'})`;
}

async function refreshWeather(notify = false) {
  try {
    const w = await fetchWeather();
    $('weatherText').textContent = `${w.temp}°C`;
    if (notify) showToast(`${w.place}: ${w.temp}°C · ${w.desc}`);
  } catch {
    $('weatherText').textContent = '--°C';
    if (notify) showToast('Weather load nahi ho paya');
  }
}

function isStandalone() {
  return window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true;
}

function renderDiagnostics() {
  const cells = [
    ['MODE', isStandalone() ? 'INSTALLED APP' : 'BROWSER'],
    ['NETWORK', navigator.onLine ? 'ONLINE' : 'OFFLINE'],
    ['VOICE STT', voice.sttSupported ? 'SUPPORTED' : 'UNSUPPORTED'],
    ['VOICE TTS', voice.ttsSupported ? 'SUPPORTED' : 'UNSUPPORTED'],
    ['PLATFORM', escapeHtml(navigator.platform || 'Unknown')],
    ['SERVICE WORKER', 'serviceWorker' in navigator ? 'ACTIVE' : 'N/A'],
    ['SCREEN', `${window.innerWidth}×${window.innerHeight}`],
    ['TASKS / MEM', `${state.tasks.filter((t) => !t.done).length} / ${state.memories.length}`],
  ];
  $('diagGrid').innerHTML = cells
    .map(([k, v]) => `<div class="diag-cell"><span>${k}</span><strong>${v}</strong></div>`)
    .join('');
}

// ---------- PWA Install Prompt ----------
function updateInstallUI() {
  const installed = isStandalone();
  const tag = $('installStatusTag');
  const sysBtn = $('sysInstallBtn');
  const banner = $('installBanner');

  if (installed) {
    tag.textContent = 'INSTALLED';
    tag.classList.add('ok');
    sysBtn.textContent = '✓ INSTALLED';
    banner.classList.add('hidden');
    return;
  }

  if (deferredInstallPrompt) {
    tag.textContent = 'READY TO INSTALL';
    sysBtn.textContent = '📲 INSTALL NOW';
    banner.classList.remove('hidden');
  } else {
    tag.textContent = 'HOME SCREEN';
    sysBtn.textContent = '📲 INSTALL GUIDE';
  }
}

async function triggerInstall() {
  hudAudio.tap();
  if (isStandalone()) {
    showToast('J.A.R.V.I.S. pehle se installed hai, Sir!');
    return;
  }
  if (deferredInstallPrompt) {
    deferredInstallPrompt.prompt();
    const choice = await deferredInstallPrompt.userChoice;
    if (choice?.outcome === 'accepted') {
      showToast('Installing J.A.R.V.I.S. on your phone!');
      deferredInstallPrompt = null;
      updateInstallUI();
    }
    return;
  }
  $('installModal').classList.remove('hidden');
}

function registerServiceWorker() {
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('./sw.js').catch(() => {
      // SW requires HTTPS or localhost
    });
  }
}

// ---------- Settings UI Sync ----------
function syncSettingsUI() {
  $('apiKeyInput').value = state.settings.apiKey;
  $('modelSelect').value = state.settings.model;
  $('userTitleInput').value = state.settings.userTitle;
  $('voiceLangSelect').value = state.settings.voiceLang;
  $('speechRateRange').value = String(state.settings.speechRate);
  $('speechRateVal').textContent = `${state.settings.speechRate.toFixed(2)}x`;
  $('autoSpeakToggle').checked = state.settings.autoSpeak;
  $('sfxToggle').checked = state.settings.sfx;
  $('wakeWordToggle').checked = state.settings.wakeWord;

  hudAudio.setEnabled(state.settings.sfx);
  voice.setConfig({
    lang: state.settings.voiceLang,
    rate: state.settings.speechRate,
    autoSpeak: state.settings.autoSpeak,
    wakeWordEnabled: state.settings.wakeWord,
  });

  applyTheme(state.settings.theme);
  updateModeBadges();
}

// ---------- Wire Events ----------
function wireEvents() {
  // Navigation
  document.querySelectorAll('.nav-btn').forEach((btn) => {
    btn.addEventListener('click', () => switchTab(btn.dataset.tab));
  });

  // Reactor & Voice
  $('reactorBtn').addEventListener('click', toggleVoice);
  $('micBtn').addEventListener('click', toggleVoice);

  // Command form
  $('commandForm').addEventListener('submit', (e) => {
    e.preventDefault();
    const input = $('commandInput');
    const val = input.value.trim();
    if (!val) return;
    input.value = '';
    handleUserCommand(val);
  });

  // Quick chips
  document.querySelectorAll('.q-chip').forEach((chip) => {
    chip.addEventListener('click', () => {
      hudAudio.tap();
      handleUserCommand(chip.dataset.cmd);
    });
  });

  // Response actions
  $('speakLastBtn').addEventListener('click', () => {
    const txt = lastReplyText || $('responseText').textContent;
    voice.speak(txt, { force: true });
  });
  $('copyLastBtn').addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText($('responseText').textContent);
      showToast('Copied to clipboard');
    } catch {
      showToast('Copy failed');
    }
  });

  // Weather chip
  $('weatherChip').addEventListener('click', () => refreshWeather(true));

  // Log clear
  $('clearLogBtn').addEventListener('click', () => {
    state.logs = [];
    state.previousInteractionId = null;
    saveState();
    renderLogs();
    showToast('Mission log cleared');
  });

  // OPS inputs
  $('addTimerBtn').addEventListener('click', () => {
    const mins = parseFloat($('timerMinutesInput').value);
    const label = $('timerLabelInput').value.trim();
    if (!Number.isFinite(mins) || mins <= 0) {
      showToast('Valid minutes daalein');
      return;
    }
    addTimer(Math.round(mins * 60), label || `${mins} min timer`);
    $('timerMinutesInput').value = '';
    $('timerLabelInput').value = '';
    hudAudio.reply();
    showToast('Timer started!');
  });

  $('addTaskBtn').addEventListener('click', () => {
    const input = $('taskInput');
    if (!input.value.trim()) return;
    addTask(input.value);
    input.value = '';
    hudAudio.tap();
  });
  $('taskInput').addEventListener('keydown', (e) => {
    if (e.key === 'Enter') $('addTaskBtn').click();
  });

  $('addMemoryBtn').addEventListener('click', () => {
    const input = $('memoryInput');
    if (!input.value.trim()) return;
    addMemory(input.value);
    input.value = '';
    hudAudio.tap();
    showToast('Saved to Memory Bank');
  });
  $('memoryInput').addEventListener('keydown', (e) => {
    if (e.key === 'Enter') $('addMemoryBtn').click();
  });

  // Install events
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferredInstallPrompt = e;
    updateInstallUI();
  });
  window.addEventListener('appinstalled', () => {
    deferredInstallPrompt = null;
    updateInstallUI();
    showToast('J.A.R.V.I.S. installed successfully!');
  });
  $('installBannerBtn').addEventListener('click', triggerInstall);
  $('sysInstallBtn').addEventListener('click', triggerInstall);
  $('installBannerClose').addEventListener('click', () => $('installBanner').classList.add('hidden'));
  $('iosGuideBtn').addEventListener('click', () => $('installModal').classList.remove('hidden'));
  $('installModalClose').addEventListener('click', () => $('installModal').classList.add('hidden'));
  $('installModalBackdrop').addEventListener('click', () => $('installModal').classList.add('hidden'));

  // Settings — AI key
  $('toggleKeyBtn').addEventListener('click', () => {
    const input = $('apiKeyInput');
    const isPw = input.type === 'password';
    input.type = isPw ? 'text' : 'password';
    $('toggleKeyBtn').textContent = isPw ? 'HIDE' : 'SHOW';
  });
  $('saveKeyBtn').addEventListener('click', () => {
    state.settings.apiKey = $('apiKeyInput').value.trim();
    state.settings.model = $('modelSelect').value;
    state.previousInteractionId = null;
    saveState();
    updateModeBadges();
    hudAudio.reply();
    showToast(state.settings.apiKey ? 'Gemini Neural Core connected!' : 'Switched to Local Core');
  });
  $('modelSelect').addEventListener('change', () => {
    state.settings.model = $('modelSelect').value;
    saveState();
    updateModeBadges();
  });
  $('testAiBtn').addEventListener('click', async () => {
    const key = $('apiKeyInput').value.trim();
    const out = $('aiTestResult');
    if (!key) {
      out.textContent = 'Pehle Gemini API key enter karein (aistudio.google.com se free key mil jaati hai).';
      return;
    }
    out.textContent = 'Testing neural uplink...';
    try {
      const res = await callGemini({
        apiKey: key,
        model: $('modelSelect').value,
        userText: 'Reply in one short line confirming systems are online.',
        userTitle: state.settings.userTitle,
      });
      out.textContent = `✓ LINK OK: ${res.reply}`;
      hudAudio.reply();
    } catch (err) {
      out.textContent = `✕ Failed: ${err.message}`;
      hudAudio.error();
    }
  });
  $('resetChatMemBtn').addEventListener('click', () => {
    state.previousInteractionId = null;
    saveState();
    showToast('AI conversation context reset');
  });

  // Identity & Voice settings
  $('userTitleInput').addEventListener('input', (e) => {
    state.settings.userTitle = e.target.value.trim() || 'Sir';
    saveState();
  });
  $('voiceLangSelect').addEventListener('change', (e) => {
    state.settings.voiceLang = e.target.value;
    voice.setConfig({ lang: state.settings.voiceLang });
    saveState();
  });
  $('speechRateRange').addEventListener('input', (e) => {
    const r = parseFloat(e.target.value);
    state.settings.speechRate = r;
    $('speechRateVal').textContent = `${r.toFixed(2)}x`;
    voice.setConfig({ rate: r });
    saveState();
  });
  $('autoSpeakToggle').addEventListener('change', (e) => {
    state.settings.autoSpeak = e.target.checked;
    voice.setConfig({ autoSpeak: state.settings.autoSpeak });
    saveState();
  });
  $('sfxToggle').addEventListener('change', (e) => {
    state.settings.sfx = e.target.checked;
    hudAudio.setEnabled(state.settings.sfx);
    saveState();
    if (e.target.checked) hudAudio.tap();
  });
  $('wakeWordToggle').addEventListener('change', (e) => {
    state.settings.wakeWord = e.target.checked;
    voice.setConfig({ wakeWordEnabled: state.settings.wakeWord });
    saveState();
    updateModeBadges();
    showToast(e.target.checked ? 'Wake word active: say "Jarvis"' : 'Wake word off');
  });

  // Theme swatches
  document.querySelectorAll('.theme-swatch').forEach((btn) => {
    btn.addEventListener('click', () => {
      applyTheme(btn.dataset.setTheme);
      hudAudio.tap();
    });
  });

  window.addEventListener('online', () => showToast('Network uplink restored'));
  window.addEventListener('offline', () => showToast('Offline mode — Local Core active'));
}

// ---------- Init ----------
syncSettingsUI();
renderLogs();
renderTasks();
renderMemories();
renderTimers();
renderDiagnostics();
updateInstallUI();
updateClock();
initBattery();
refreshWeather(false);
registerServiceWorker();
wireEvents();
runBootSequence();

setInterval(updateClock, 10000);
setInterval(tickTimers, 500);
