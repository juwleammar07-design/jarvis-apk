// Precision HiDPI Canvas Arc Reactor + Audio Reactive Visualizer

const THEMES = {
  cyan: {
    primary: [0, 229, 255],
    soft: [125, 211, 252],
    hot: [224, 247, 255],
    listen: [255, 71, 87],
    think: [251, 191, 36],
  },
  amber: {
    primary: [255, 183, 3],
    soft: [255, 209, 102],
    hot: [255, 243, 209],
    listen: [255, 71, 87],
    think: [56, 189, 248],
  },
  crimson: {
    primary: [255, 59, 92],
    soft: [255, 143, 163],
    hot: [255, 229, 234],
    listen: [251, 191, 36],
    think: [0, 229, 255],
  },
};

function rgba(rgb, a) {
  return `rgba(${rgb[0]}, ${rgb[1]}, ${rgb[2]}, ${a})`;
}

export class ArcReactor {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.theme = 'cyan';
    this.state = 'standby'; // standby | listening | thinking | speaking
    this.audioLevel = 0;
    this.smoothLevel = 0;
    this.angle = 0;
    this.lastTs = 0;
    this.rafId = null;
    this.bars = new Array(48).fill(0);

    this.resize();
    window.addEventListener('resize', () => this.resize());
  }

  resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const size = Math.max(220, Math.round(this.canvas.clientWidth || 244));
    this.size = size;
    this.canvas.width = Math.round(size * dpr);
    this.canvas.height = Math.round(size * dpr);
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  setTheme(theme) {
    if (THEMES[theme]) this.theme = theme;
  }

  setState(state) {
    this.state = state;
  }

  setAudioLevel(level) {
    this.audioLevel = Math.max(0, Math.min(1, level));
  }

  start() {
    if (this.rafId) return;
    this.lastTs = performance.now();
    const loop = (ts) => {
      const dt = Math.min(0.05, (ts - this.lastTs) / 1000);
      this.lastTs = ts;
      this.render(ts / 1000, dt);
      this.rafId = requestAnimationFrame(loop);
    };
    this.rafId = requestAnimationFrame(loop);
  }

  getActiveColors() {
    const t = THEMES[this.theme] || THEMES.cyan;
    if (this.state === 'listening') return { main: t.listen, soft: [255, 160, 170], hot: [255, 240, 242] };
    if (this.state === 'thinking') return { main: t.think, soft: [253, 230, 138], hot: [255, 251, 235] };
    return { main: t.primary, soft: t.soft, hot: t.hot };
  }

  render(time, dt) {
    const ctx = this.ctx;
    const s = this.size;
    const cx = s / 2;
    const cy = s / 2;
    const R = s * 0.45;
    const { main, soft, hot } = this.getActiveColors();

    // Speed scales with state
    const speed =
      this.state === 'thinking' ? 2.6 :
      this.state === 'listening' ? 1.5 :
      this.state === 'speaking' ? 1.85 :
      0.55;
    this.angle += dt * speed;

    // Synthetic speaking harmonic pulse if no real mic input
    let targetLevel = this.audioLevel;
    if (this.state === 'speaking') {
      targetLevel = Math.max(targetLevel, 0.35 + 0.4 * Math.abs(Math.sin(time * 9.5)) * Math.abs(Math.cos(time * 3.8)));
    } else if (this.state === 'listening' && targetLevel < 0.08) {
      targetLevel = 0.14 + 0.12 * Math.sin(time * 7);
    } else if (this.state === 'thinking') {
      targetLevel = 0.25 + 0.15 * Math.sin(time * 6);
    }
    this.smoothLevel += (targetLevel - this.smoothLevel) * Math.min(1, dt * 14);

    ctx.clearRect(0, 0, s, s);

    // 1. Ambient Radial Bloom
    const bloomR = R * (1.05 + this.smoothLevel * 0.22);
    const bloom = ctx.createRadialGradient(cx, cy, R * 0.05, cx, cy, bloomR);
    bloom.addColorStop(0, rgba(main, 0.3 + this.smoothLevel * 0.24));
    bloom.addColorStop(0.45, rgba(main, 0.11));
    bloom.addColorStop(1, rgba(main, 0));
    ctx.fillStyle = bloom;
    ctx.beginPath();
    ctx.arc(cx, cy, bloomR, 0, Math.PI * 2);
    ctx.fill();

    // 2. Reactive Frequency Equalizer Ring
    const barCount = this.bars.length;
    const baseBarR = R * 0.9;
    ctx.lineWidth = 2.2;
    ctx.lineCap = 'round';
    for (let i = 0; i < barCount; i++) {
      const a = (i / barCount) * Math.PI * 2 - Math.PI / 2;
      const wave =
        this.state === 'speaking' || this.state === 'listening'
          ? (0.28 + 0.72 * Math.abs(Math.sin(time * 10 + i * 0.55))) * (0.35 + this.smoothLevel * 1.1)
          : this.state === 'thinking'
            ? 0.18 + 0.35 * Math.pow(Math.max(0, Math.sin(a * 2 - time * 6)), 2)
            : 0.08 + 0.06 * Math.sin(time * 2 + i * 0.4);
      this.bars[i] += (wave - this.bars[i]) * Math.min(1, dt * 16);
      const len = R * 0.03 + this.bars[i] * R * 0.15;
      const x1 = cx + Math.cos(a) * baseBarR;
      const y1 = cy + Math.sin(a) * baseBarR;
      const x2 = cx + Math.cos(a) * (baseBarR + len);
      const y2 = cy + Math.sin(a) * (baseBarR + len);

      ctx.strokeStyle = rgba(this.bars[i] > 0.45 ? hot : main, 0.28 + this.bars[i] * 0.65);
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.stroke();
    }

    // 3. Outer Segmented Telemetry Ring (CW)
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(this.angle * 0.35);
    const outerR = R * 0.84;
    ctx.strokeStyle = rgba(main, 0.65);
    ctx.lineWidth = 3.2;
    ctx.shadowColor = rgba(main, 0.8);
    ctx.shadowBlur = 10;
    for (let i = 0; i < 6; i++) {
      const start = (i * Math.PI) / 3 + 0.09;
      const end = start + 0.72;
      ctx.beginPath();
      ctx.arc(0, 0, outerR, start, end);
      ctx.stroke();
    }
    ctx.restore();

    // 4. Precision Degree Ticks Ring (CCW)
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(-this.angle * 0.28);
    const tickR = R * 0.75;
    for (let i = 0; i < 36; i++) {
      const a = (i / 36) * Math.PI * 2;
      const major = i % 3 === 0;
      ctx.strokeStyle = rgba(soft, major ? 0.7 : 0.28);
      ctx.lineWidth = major ? 1.8 : 1;
      ctx.beginPath();
      ctx.moveTo(Math.cos(a) * (tickR - (major ? 6 : 3)), Math.sin(a) * (tickR - (major ? 6 : 3)));
      ctx.lineTo(Math.cos(a) * tickR, Math.sin(a) * tickR);
      ctx.stroke();
    }
    ctx.restore();

    // 5. Outer Housing Ring
    ctx.save();
    ctx.shadowColor = rgba(main, 0.9);
    ctx.shadowBlur = 14;
    ctx.strokeStyle = rgba(main, 0.9);
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(cx, cy, R * 0.66, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();

    // 6. 10 Copper/Plasma Arc Reactor Coils
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(this.angle * 0.12);
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2;
      ctx.save();
      ctx.rotate(a);
      ctx.fillStyle = rgba(soft, 0.85);
      ctx.shadowColor = rgba(main, 0.95);
      ctx.shadowBlur = 10;
      ctx.beginPath();
      ctx.roundRect(R * 0.48, -R * 0.048, R * 0.165, R * 0.096, 3);
      ctx.fill();

      ctx.strokeStyle = rgba(hot, 0.85);
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.restore();
    }
    ctx.restore();

    // 7. Inner Rotating Arc Segments
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(-this.angle * 0.85);
    ctx.strokeStyle = rgba(hot, 0.8);
    ctx.lineWidth = 2.4;
    for (let i = 0; i < 3; i++) {
      const sA = (i * Math.PI * 2) / 3 + 0.15;
      ctx.beginPath();
      ctx.arc(0, 0, R * 0.41, sA, sA + 1.45);
      ctx.stroke();
    }
    ctx.restore();

    // 8. Subtle Mark-VI Triangular Geometry
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(this.state === 'thinking' ? this.angle * 0.7 : Math.sin(time * 0.7) * 0.05);
    const triR = R * 0.34;
    ctx.strokeStyle = rgba(hot, 0.55 + this.smoothLevel * 0.35);
    ctx.lineWidth = 2;
    ctx.lineJoin = 'round';
    ctx.shadowColor = rgba(main, 0.8);
    ctx.shadowBlur = 8;
    ctx.beginPath();
    for (let i = 0; i < 3; i++) {
      const a = (i * Math.PI * 2) / 3 - Math.PI / 2;
      const x = Math.cos(a) * triR;
      const y = Math.sin(a) * triR;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.closePath();
    ctx.stroke();
    ctx.restore();

    // 9. Inner Brilliant Energy Core
    const pulse = 1 + Math.sin(time * 3.8) * 0.045 + this.smoothLevel * 0.16;
    const coreGrad = ctx.createRadialGradient(cx, cy, 0, cx, cy, R * 0.3 * pulse);
    coreGrad.addColorStop(0, '#ffffff');
    coreGrad.addColorStop(0.32, rgba(hot, 0.96));
    coreGrad.addColorStop(0.65, rgba(main, 0.75));
    coreGrad.addColorStop(1, rgba(main, 0));
    ctx.fillStyle = coreGrad;
    ctx.beginPath();
    ctx.arc(cx, cy, R * 0.3 * pulse, 0, Math.PI * 2);
    ctx.fill();

    // Crisp core rim
    ctx.strokeStyle = rgba(hot, 0.95);
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.arc(cx, cy, R * 0.21, 0, Math.PI * 2);
    ctx.stroke();
  }
}
