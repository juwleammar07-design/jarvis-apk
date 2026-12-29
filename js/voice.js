// Voice Engine: Speech-to-Text (Web Speech), Text-to-Speech, Mic Level Meter, Wake Word

const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;

export class VoiceEngine {
  constructor({ onTranscript, onInterim, onListeningChange, onSpeakingChange, onLevel, onError }) {
    this.onTranscript = onTranscript;
    this.onInterim = onInterim;
    this.onListeningChange = onListeningChange;
    this.onSpeakingChange = onSpeakingChange;
    this.onLevel = onLevel;
    this.onError = onError;

    this.lang = 'en-IN';
    this.rate = 1.05;
    this.autoSpeak = true;
    this.wakeWordEnabled = false;
    this.isListening = false;
    this.isCommandSession = false;
    this.isSpeaking = false;

    this.recognition = null;
    this.micStream = null;
    this.analyserCtx = null;
    this.levelRaf = null;
    this.voices = [];

    if (window.speechSynthesis) {
      const loadVoices = () => {
        this.voices = window.speechSynthesis.getVoices() || [];
      };
      loadVoices();
      window.speechSynthesis.onvoiceschanged = loadVoices;
    }
  }

  get sttSupported() {
    return Boolean(SpeechRecognition);
  }

  get ttsSupported() {
    return Boolean(window.speechSynthesis);
  }

  setConfig({ lang, rate, autoSpeak, wakeWordEnabled }) {
    if (lang) this.lang = lang;
    if (typeof rate === 'number') this.rate = rate;
    if (typeof autoSpeak === 'boolean') this.autoSpeak = autoSpeak;
    if (typeof wakeWordEnabled === 'boolean') {
      const changed = this.wakeWordEnabled !== wakeWordEnabled;
      this.wakeWordEnabled = wakeWordEnabled;
      if (changed) {
        if (wakeWordEnabled) this.startWakeLoop();
        else if (!this.isCommandSession) this.stopListening();
      }
    }
  }

  async startMicMeter() {
    if (!navigator.mediaDevices?.getUserMedia) return;
    try {
      this.micStream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      this.analyserCtx = new AudioCtx();
      const src = this.analyserCtx.createMediaStreamSource(this.micStream);
      const analyser = this.analyserCtx.createAnalyser();
      analyser.fftSize = 256;
      src.connect(analyser);
      const data = new Uint8Array(analyser.frequencyBinCount);

      const tick = () => {
        if (!this.isListening) return;
        analyser.getByteFrequencyData(data);
        let sum = 0;
        for (let i = 0; i < data.length; i++) sum += data[i];
        const level = Math.min(1, (sum / data.length) / 85);
        this.onLevel?.(level);
        this.levelRaf = requestAnimationFrame(tick);
      };
      tick();
    } catch {
      // Non-fatal; SpeechRecognition can still operate without custom visualizer meter
    }
  }

  stopMicMeter() {
    if (this.levelRaf) cancelAnimationFrame(this.levelRaf);
    this.levelRaf = null;
    if (this.micStream) {
      this.micStream.getTracks().forEach((t) => t.stop());
      this.micStream = null;
    }
    if (this.analyserCtx) {
      this.analyserCtx.close().catch(() => {});
      this.analyserCtx = null;
    }
    this.onLevel?.(0);
  }

  startCommandListening() {
    if (!this.sttSupported) {
      this.onError?.('Is browser me Voice Input support nahi hai — Chrome/Safari use karein ya type karein.');
      return;
    }
    this.stopSpeaking();
    this.isCommandSession = true;
    this.beginRecognition({ continuous: false });
  }

  startWakeLoop() {
    if (!this.sttSupported || !this.wakeWordEnabled || this.isSpeaking) return;
    this.isCommandSession = false;
    this.beginRecognition({ continuous: true });
  }

  beginRecognition({ continuous = false } = {}) {
    if (this.recognition) {
      try {
        this.recognition.onend = null;
        this.recognition.abort();
      } catch {
        // ignore
      }
      this.recognition = null;
    }

    const rec = new SpeechRecognition();
    rec.lang = this.lang;
    rec.interimResults = true;
    rec.maxAlternatives = 1;
    rec.continuous = continuous;

    let finalText = '';

    rec.onstart = () => {
      this.isListening = true;
      if (this.isCommandSession) {
        this.onListeningChange?.(true, 'command');
        this.startMicMeter();
      } else {
        this.onListeningChange?.(false, 'wake');
      }
    };

    rec.onresult = (event) => {
      let interim = '';
      for (let i = event.resultIndex; i < event.results.length; i++) {
        const res = event.results[i];
        const transcript = res[0]?.transcript || '';
        if (res.isFinal) {
          finalText += ' ' + transcript;
        } else {
          interim += transcript;
        }
      }

      const combined = (finalText + ' ' + interim).trim();

      if (!this.isCommandSession && this.wakeWordEnabled) {
        const lower = combined.toLowerCase();
        const wakeMatch = lower.match(/\b(?:hey\s+)?jarvis\b[,:\s]*(.*)/i);
        if (wakeMatch) {
          const remainder = (wakeMatch[1] || '').trim();
          finalText = '';
          if (remainder.length > 2) {
            this.onTranscript?.(remainder);
          } else {
            this.startCommandListening();
          }
        }
        return;
      }

      if (interim) this.onInterim?.(interim.trim());

      if (finalText.trim() && !continuous) {
        const spoken = finalText.trim();
        finalText = '';
        this.onTranscript?.(spoken);
      }
    };

    rec.onerror = (event) => {
      if (event.error === 'no-speech' || event.error === 'aborted') return;
      if (event.error === 'not-allowed' || event.error === 'service-not-allowed') {
        this.wakeWordEnabled = false;
        this.onError?.('Mic permission blocked hai — browser settings me Allow karein.');
      } else if (this.isCommandSession) {
        this.onError?.(`Voice error: ${event.error}`);
      }
    };

    rec.onend = () => {
      const wasCommand = this.isCommandSession;
      this.isListening = false;
      this.stopMicMeter();
      this.onInterim?.('');
      this.onListeningChange?.(false, 'idle');

      // Resume wake-word monitoring after command completes
      if (this.wakeWordEnabled && !this.isSpeaking && !wasCommand) {
        setTimeout(() => {
          if (this.wakeWordEnabled && !this.isListening && !this.isSpeaking) {
            this.startWakeLoop();
          }
        }, 450);
      } else if (this.wakeWordEnabled && !this.isSpeaking && wasCommand) {
        setTimeout(() => {
          if (this.wakeWordEnabled && !this.isListening && !this.isSpeaking) {
            this.startWakeLoop();
          }
        }, 1200);
      }
    };

    this.recognition = rec;
    try {
      rec.start();
    } catch {
      this.isListening = false;
    }
  }

  stopListening() {
    this.isCommandSession = false;
    if (this.recognition) {
      try {
        this.recognition.onend = null;
        this.recognition.stop();
      } catch {
        // ignore
      }
      this.recognition = null;
    }
    this.isListening = false;
    this.stopMicMeter();
    this.onInterim?.('');
    this.onListeningChange?.(false, 'idle');
  }

  pickBestVoice(text) {
    if (!this.voices.length) return null;
    const hasDevanagari = /[\u0900-\u097F]/.test(text);
    const preferredOrder = hasDevanagari
      ? ['hi-IN', 'hi']
      : this.lang === 'hi-IN'
        ? ['hi-IN', 'en-IN', 'en-GB']
        : ['en-GB', 'en-IN', 'en-US'];

    for (const code of preferredOrder) {
      const matches = this.voices.filter((v) => v.lang.toLowerCase().startsWith(code.toLowerCase()));
      if (matches.length) {
        // Prefer male / refined voice names reminiscent of JARVIS where available
        const refined = matches.find((v) => /daniel|rishi|male|google uk english male|oliver|arthur/i.test(v.name));
        return refined || matches[0];
      }
    }
    return this.voices[0];
  }

  speak(text, { force = false } = {}) {
    if (!this.ttsSupported) return;
    if (!force && !this.autoSpeak) return;

    this.stopSpeaking();
    const cleaned = text
      .replace(/[*_`#>\[\]]/g, '')
      .replace(/https?:\/\/\S+/g, '')
      .trim();
    if (!cleaned) return;

    const utter = new SpeechSynthesisUtterance(cleaned);
    const voice = this.pickBestVoice(cleaned);
    if (voice) utter.voice = voice;
    utter.lang = voice?.lang || this.lang;
    utter.rate = this.rate;
    utter.pitch = 0.96;

    utter.onstart = () => {
      this.isSpeaking = true;
      this.onSpeakingChange?.(true);
    };
    utter.onend = () => {
      this.isSpeaking = false;
      this.onSpeakingChange?.(false);
      if (this.wakeWordEnabled && !this.isListening) {
        setTimeout(() => this.startWakeLoop(), 400);
      }
    };
    utter.onerror = () => {
      this.isSpeaking = false;
      this.onSpeakingChange?.(false);
    };

    window.speechSynthesis.speak(utter);
  }

  stopSpeaking() {
    if (!this.ttsSupported) return;
    window.speechSynthesis.cancel();
    if (this.isSpeaking) {
      this.isSpeaking = false;
      this.onSpeakingChange?.(false);
    }
  }
}
