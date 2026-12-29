// Synthesized Web Audio Sci-Fi Sound Engine (Zero external MP3 files, 100% offline)

class HudAudio {
  constructor() {
    this.ctx = null;
    this.enabled = true;
  }

  setEnabled(flag) {
    this.enabled = Boolean(flag);
  }

  ensureContext() {
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return null;
      this.ctx = new AudioCtx();
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  tone({ freq = 660, endFreq = null, duration = 0.12, type = 'sine', gain = 0.08, delay = 0 } = {}) {
    if (!this.enabled) return;
    const ctx = this.ensureContext();
    if (!ctx) return;

    const now = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const amp = ctx.createGain();

    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    if (endFreq !== null) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(40, endFreq), now + duration);
    }

    amp.gain.setValueAtTime(0.0001, now);
    amp.gain.linearRampToValueAtTime(gain, now + 0.015);
    amp.gain.exponentialRampToValueAtTime(0.0001, now + duration);

    osc.connect(amp);
    amp.connect(ctx.destination);

    osc.start(now);
    osc.stop(now + duration + 0.02);
  }

  boot() {
    this.tone({ freq: 180, endFreq: 720, duration: 0.42, type: 'triangle', gain: 0.07 });
    this.tone({ freq: 520, endFreq: 1040, duration: 0.25, type: 'sine', gain: 0.055, delay: 0.18 });
    this.tone({ freq: 880, duration: 0.18, type: 'sine', gain: 0.05, delay: 0.42 });
  }

  tap() {
    this.tone({ freq: 620, endFreq: 880, duration: 0.07, type: 'sine', gain: 0.05 });
  }

  listenStart() {
    this.tone({ freq: 520, endFreq: 980, duration: 0.11, type: 'sine', gain: 0.07 });
    this.tone({ freq: 980, endFreq: 1180, duration: 0.09, type: 'triangle', gain: 0.04, delay: 0.08 });
  }

  listenStop() {
    this.tone({ freq: 820, endFreq: 420, duration: 0.11, type: 'sine', gain: 0.055 });
  }

  thinking() {
    this.tone({ freq: 440, endFreq: 660, duration: 0.09, type: 'triangle', gain: 0.04 });
    this.tone({ freq: 660, endFreq: 520, duration: 0.09, type: 'triangle', gain: 0.035, delay: 0.09 });
  }

  reply() {
    this.tone({ freq: 660, duration: 0.08, type: 'sine', gain: 0.05 });
    this.tone({ freq: 990, duration: 0.13, type: 'sine', gain: 0.05, delay: 0.06 });
  }

  error() {
    this.tone({ freq: 300, endFreq: 190, duration: 0.18, type: 'sawtooth', gain: 0.045 });
  }

  alarm() {
    // Plays even if UI SFX is quiet? Keep respectful of enabled toggle + vibrate in app.
    for (let i = 0; i < 3; i++) {
      this.tone({ freq: 980, endFreq: 1240, duration: 0.18, type: 'triangle', gain: 0.1, delay: i * 0.28 });
      this.tone({ freq: 740, duration: 0.14, type: 'sine', gain: 0.08, delay: i * 0.28 + 0.13 });
    }
  }
}

export const hudAudio = new HudAudio();
