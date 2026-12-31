type SfxName =
  | 'shootRed'
  | 'shootBlue'
  | 'shootPurple'
  | 'missile'
  | 'hit'
  | 'enemyShoot'
  | 'explosion'
  | 'bossExplosion'
  | 'pickup'
  | 'graze'
  | 'playerHit'
  | 'lowHp'
  | 'bomb'
  | 'warning'
  | 'click'
  | 'thunder'
  | 'stageClear'
  | 'gameOver'
  | 'energy'
  | 'iceCrack'
  | 'valve'
  | 'secret'
  | 'lootCrystal'
  | 'lootSustain'
  | 'lootOneUp'
  | 'lootRadio'
  | 'radioCall'
  | 'jetFlyby'
  | 'orbitalCharge'
  | 'orbitalBeam'
  | 'medalChain'
  | 'shieldBreak'
  | 'chrono';

interface BgmDef {
  bpm: number;
  root: number;
  scale: number[];
  prog: number[];
  lead: (number | null)[];
  energy: 0 | 1 | 2;
  wave: OscillatorType;
}

const SCALES: Record<string, number[]> = {
  minor: [0, 2, 3, 5, 7, 8, 10],
  phrygian: [0, 1, 3, 5, 7, 8, 10],
  dorian: [0, 2, 3, 5, 7, 9, 10],
  major: [0, 2, 4, 5, 7, 9, 11],
  harmonic: [0, 2, 3, 5, 7, 8, 11],
};

const BGM_DEFS: Record<string, BgmDef> = {
  title: {
    bpm: 84, root: 45, scale: SCALES.dorian, prog: [0, 5, 3, 4], energy: 0, wave: 'triangle',
    lead: [4, null, null, 6, 7, null, 4, null, 2, null, null, 4, 0, null, 2, null, 4, null, null, 7, 9, null, 7, null, 6, null, 4, null, 2, null, null, null],
  },
  stage1: {
    bpm: 126, root: 50, scale: SCALES.phrygian, prog: [0, 5, 3, 4], energy: 1, wave: 'square',
    lead: [4, null, 5, 4, 2, null, 0, 2, 4, null, 7, 5, 4, null, 2, null, 4, 5, 7, null, 5, 4, 2, null, 0, 2, 4, null, 2, 0, null, null],
  },
  stage2: {
    bpm: 122, root: 52, scale: SCALES.minor, prog: [0, 5, 2, 4], energy: 1, wave: 'triangle',
    lead: [4, null, null, 2, 4, 5, null, 4, 2, null, 0, null, 2, 4, null, null, 5, null, 7, null, 5, 4, 2, null, 4, null, 5, 4, 2, null, 0, null],
  },
  stage3: {
    bpm: 132, root: 48, scale: SCALES.minor, prog: [0, 4, 5, 3], energy: 2, wave: 'sawtooth',
    lead: [7, null, 6, 7, 9, null, 7, 4, 5, null, 4, 5, 7, null, 5, 2, 4, null, 5, 4, 2, null, 0, 2, 4, 5, 7, null, 5, 4, null, null],
  },
  stage4: {
    bpm: 130, root: 43, scale: SCALES.dorian, prog: [0, 3, 5, 4], energy: 2, wave: 'square',
    lead: [4, null, 5, null, 7, 5, 4, null, 2, null, 4, 2, 0, null, 2, null, 4, 5, 7, null, 9, null, 7, 5, 4, null, 5, 4, 2, null, 0, null],
  },
  stage5: {
    bpm: 118, root: 53, scale: SCALES.minor, prog: [0, 5, 3, 4], energy: 1, wave: 'sine',
    lead: [7, null, null, 9, 7, null, 5, null, 4, null, 5, null, 7, null, null, null, 9, null, 7, 5, 4, null, 2, null, 4, null, 5, 7, 5, null, null, null],
  },
  stage6: {
    bpm: 136, root: 49, scale: SCALES.phrygian, prog: [0, 1, 5, 4], energy: 2, wave: 'sawtooth',
    lead: [4, 5, 4, 2, 4, null, 7, null, 6, 5, 4, null, 2, 0, null, null, 4, 5, 7, 8, 7, null, 5, 4, 2, null, 4, 5, 4, null, 0, null],
  },
  stage7: {
    bpm: 142, root: 51, scale: SCALES.harmonic, prog: [0, 5, 3, 4], energy: 2, wave: 'square',
    lead: [7, null, 9, 8, 7, null, 5, 4, 5, 7, null, 9, 8, null, 7, null, 4, null, 5, 7, 8, null, 7, 5, 4, 5, 7, null, 9, null, 7, null],
  },
  stage8: {
    bpm: 128, root: 40, scale: SCALES.phrygian, prog: [0, 5, 3, 4], energy: 2, wave: 'triangle',
    lead: [4, null, null, 7, 8, null, 7, 5, 4, null, 2, null, 4, 5, null, null, 7, 8, null, 9, 8, 7, 5, null, 4, null, 5, 4, 2, null, 0, null],
  },
  stageEX: {
    bpm: 138, root: 55, scale: SCALES.major, prog: [0, 4, 5, 3], energy: 2, wave: 'square',
    lead: [4, null, 5, 7, 9, null, 7, 5, 4, 5, 7, null, 9, null, 11, null, 9, null, 7, 5, 7, null, 9, 7, 5, 4, 5, 7, 9, null, 7, null],
  },
};

class AudioManager {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private musicGain: GainNode | null = null;
  private sfxGain: GainNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private lastSfx: Record<string, number> = {};
  private bgmKey: string | null = null;
  private bgmTimer: number | null = null;
  private bgmStep = 0;
  private bgmNextTime = 0;
  private bgmPaused = false;
  muted = false;

  constructor() {
    try {
      this.muted = localStorage.getItem('kb_muted') === '1';
    } catch {
      this.muted = false;
    }
  }

  get isUnlocked(): boolean {
    return this.ctx !== null;
  }

  unlock(): void {
    if (!this.ctx) {
      const ACtor: typeof AudioContext | undefined =
        window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!ACtor) return;
      try {
        this.ctx = new ACtor();
      } catch {
        return;
      }
      this.master = this.ctx.createGain();
      this.master.gain.value = this.muted ? 0 : 0.9;
      this.master.connect(this.ctx.destination);

      this.musicGain = this.ctx.createGain();
      this.musicGain.gain.value = 0.55;
      this.musicGain.connect(this.master);

      this.sfxGain = this.ctx.createGain();
      this.sfxGain.gain.value = 0.85;
      this.sfxGain.connect(this.master);

      // 1.5 seconds of white noise, reused by every noise based effect
      const len = Math.floor(this.ctx.sampleRate * 1.5);
      const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const data = buf.getChannelData(0);
      for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
      this.noiseBuffer = buf;
    }
    if (this.ctx.state === 'suspended') void this.ctx.resume();
    if (this.bgmKey && !this.bgmTimer) this.startBgm(this.bgmKey);
  }

  toggleMuted(): boolean {
    this.setMuted(!this.muted);
    return this.muted;
  }

  setMuted(m: boolean): void {
    this.muted = m;
    try {
      localStorage.setItem('kb_muted', m ? '1' : '0');
    } catch {
      /* ignore */
    }
    if (this.master && this.ctx) {
      this.master.gain.cancelScheduledValues(this.ctx.currentTime);
      this.master.gain.setTargetAtTime(m ? 0 : 0.9, this.ctx.currentTime, 0.02);
    }
  }

  private midi(n: number): number {
    return 440 * Math.pow(2, (n - 69) / 12);
  }

  private tone(
    freq0: number,
    freq1: number,
    dur: number,
    type: OscillatorType,
    vol: number,
    when?: number,
    dest?: AudioNode,
    filterFreq?: number,
  ): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const t0 = when ?? ctx.currentTime;
    const out = dest ?? this.sfxGain;
    if (!out) return;
    const osc = ctx.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(Math.max(20, freq0), t0);
    if (freq1 !== freq0) osc.frequency.exponentialRampToValueAtTime(Math.max(20, freq1), t0 + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, vol), t0 + Math.min(0.012, dur * 0.25));
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    let last: AudioNode = osc;
    if (filterFreq) {
      const f = ctx.createBiquadFilter();
      f.type = 'lowpass';
      f.frequency.setValueAtTime(filterFreq, t0);
      osc.connect(f);
      last = f;
    }
    last.connect(g);
    g.connect(out);
    osc.start(t0);
    osc.stop(t0 + dur + 0.03);
  }

  private noise(
    dur: number,
    vol: number,
    filterType: BiquadFilterType,
    freq0: number,
    freq1: number,
    when?: number,
    q = 0.8,
    dest?: AudioNode,
  ): void {
    const ctx = this.ctx;
    if (!ctx || !this.noiseBuffer) return;
    const t0 = when ?? ctx.currentTime;
    const out = dest ?? this.sfxGain;
    if (!out) return;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const f = ctx.createBiquadFilter();
    f.type = filterType;
    f.Q.value = q;
    f.frequency.setValueAtTime(Math.max(30, freq0), t0);
    if (freq1 !== freq0) f.frequency.exponentialRampToValueAtTime(Math.max(30, freq1), t0 + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(Math.max(0.0002, vol), t0);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    src.connect(f);
    f.connect(g);
    g.connect(out);
    src.start(t0, Math.random() * 0.4);
    src.stop(t0 + dur + 0.03);
  }

  playSfx(name: SfxName): void {
    const ctx = this.ctx;
    if (!ctx || !this.master || this.muted) return;
    if (ctx.state === 'suspended') void ctx.resume();
    const now = ctx.currentTime;
    const throttles: Partial<Record<SfxName, number>> = {
      shootRed: 0.07,
      shootBlue: 0.09,
      shootPurple: 0.08,
      missile: 0.13,
      hit: 0.05,
      enemyShoot: 0.07,
      explosion: 0.045,
      graze: 0.06,
      pickup: 0.035,
      click: 0.04,
    };
    const gap = throttles[name];
    if (gap !== undefined && now - (this.lastSfx[name] ?? -10) < gap) return;
    this.lastSfx[name] = now;

    switch (name) {
      case 'shootRed':
        this.tone(980, 520, 0.045, 'square', 0.022);
        break;
      case 'shootBlue':
        this.tone(520, 1180, 0.055, 'sawtooth', 0.016, now, undefined, 2400);
        break;
      case 'shootPurple':
        this.tone(640, 960, 0.07, 'triangle', 0.032);
        this.tone(320, 480, 0.07, 'sine', 0.018);
        break;
      case 'missile':
        this.tone(240, 560, 0.09, 'sawtooth', 0.02, now, undefined, 1200);
        this.noise(0.07, 0.035, 'highpass', 900, 500);
        break;
      case 'hit':
        this.tone(1500, 860, 0.035, 'square', 0.017);
        break;
      case 'enemyShoot':
        this.tone(250, 160, 0.055, 'square', 0.016);
        break;
      case 'explosion':
        this.noise(0.3, 0.17, 'lowpass', 700, 90, now, 0.7);
        this.tone(120, 38, 0.24, 'sine', 0.17);
        break;
      case 'bossExplosion':
        this.noise(0.65, 0.22, 'lowpass', 900, 60, now, 0.7);
        this.tone(78, 26, 0.55, 'sine', 0.24);
        break;
      case 'pickup':
        [660, 880, 1320].forEach((f, i) => this.tone(f, f, 0.1, 'triangle', 0.05, now + i * 0.055));
        break;
      case 'graze':
        this.tone(1850, 1450, 0.035, 'sine', 0.024);
        break;
      case 'playerHit':
        this.noise(0.42, 0.24, 'lowpass', 1400, 120, now, 0.8);
        this.tone(320, 60, 0.42, 'sawtooth', 0.16);
        break;
      case 'lowHp':
        // Urgent two-beep low-life alarm layered on top of the heavy hit impact.
        this.tone(980, 980, 0.11, 'square', 0.055, now, undefined, 2200);
        this.tone(740, 740, 0.14, 'square', 0.055, now + 0.15, undefined, 2200);
        this.noise(0.18, 0.05, 'bandpass', 1800, 1200, now + 0.15, 1.2);
        break;
      case 'bomb':
        this.noise(0.95, 0.28, 'lowpass', 2200, 80, now, 0.6);
        this.tone(170, 32, 0.85, 'sine', 0.3);
        this.tone(900, 180, 0.4, 'triangle', 0.09);
        break;
      case 'warning':
        for (let i = 0; i < 6; i++) {
          const f = i % 2 === 0 ? 520 : 390;
          this.tone(f, f, 0.22, 'sawtooth', 0.055, now + i * 0.24, undefined, 1400);
        }
        break;
      case 'click':
        this.tone(760, 1080, 0.05, 'triangle', 0.045);
        break;
      case 'thunder':
        this.noise(1.1, 0.16, 'lowpass', 380, 55, now, 0.5);
        this.tone(62, 34, 0.8, 'sine', 0.12);
        break;
      case 'stageClear':
        [523, 659, 784, 1047, 1319, 1568].forEach((f, i) => {
          this.tone(f, f, 0.22, 'triangle', 0.075, now + i * 0.1);
          this.tone(f / 2, f / 2, 0.22, 'square', 0.022, now + i * 0.1);
        });
        break;
      case 'gameOver':
        [440, 392, 330, 262, 196].forEach((f, i) => this.tone(f, f * 0.94, 0.38, 'triangle', 0.085, now + i * 0.19));
        break;
      case 'energy':
        this.tone(320, 1500, 0.38, 'triangle', 0.08);
        this.noise(0.25, 0.05, 'highpass', 1800, 3000);
        break;
      case 'iceCrack':
        this.noise(0.4, 0.15, 'highpass', 2200, 900, now, 1.4);
        this.tone(1900, 700, 0.18, 'triangle', 0.055);
        break;
      case 'valve':
        this.noise(0.35, 0.17, 'highpass', 3000, 800, now, 2);
        this.tone(900, 220, 0.3, 'triangle', 0.07);
        break;
      case 'secret':
        [784, 988, 1175, 1568].forEach((f, i) => this.tone(f, f, 0.25, 'sine', 0.08, now + i * 0.09));
        break;
      case 'lootCrystal':
        // crisp crystalline arpeggio
        [1175, 1568, 2093].forEach((f, i) => this.tone(f, f * 1.01, 0.13, 'sine', 0.055, now + i * 0.045));
        this.noise(0.08, 0.025, 'highpass', 4200, 7000);
        break;
      case 'lootSustain':
        [523, 659, 784].forEach((f, i) => this.tone(f, f, 0.16, 'triangle', 0.06, now + i * 0.06));
        break;
      case 'lootOneUp':
        [523, 659, 784, 1047, 1319, 1568].forEach((f, i) => this.tone(f, f, 0.28, 'triangle', 0.08, now + i * 0.075));
        this.tone(262, 262, 0.6, 'sine', 0.05);
        break;
      case 'radioCall':
        // squelch burst + dual radio beeps
        this.noise(0.06, 0.045, 'bandpass', 2600, 1400, now, 3);
        this.tone(1320, 1320, 0.07, 'square', 0.03, now + 0.05, undefined, 2400);
        this.tone(990, 990, 0.07, 'square', 0.03, now + 0.15, undefined, 2400);
        break;
      case 'lootRadio':
      case 'jetFlyby':
        this.noise(0.55, 0.11, 'bandpass', 1400, 320, now, 0.9);
        this.tone(260, 90, 0.5, 'sawtooth', 0.035, now, undefined, 900);
        break;
      case 'orbitalCharge':
        this.tone(110, 880, 0.95, 'sawtooth', 0.075, now, undefined, 1600);
        this.tone(660, 1320, 0.95, 'sine', 0.035);
        break;
      case 'orbitalBeam':
        this.noise(1.2, 0.22, 'bandpass', 2400, 700, now, 0.7);
        this.tone(180, 52, 1.1, 'sawtooth', 0.14, now, undefined, 1100);
        this.tone(1200, 420, 0.9, 'sine', 0.06);
        break;
      case 'medalChain':
        this.tone(1047, 1568, 0.09, 'sine', 0.05);
        this.tone(1568, 2093, 0.11, 'triangle', 0.04, now + 0.05);
        break;
      case 'shieldBreak':
        this.noise(0.28, 0.14, 'highpass', 2600, 600, now, 1.6);
        this.tone(880, 180, 0.26, 'sine', 0.075);
        break;
      case 'chrono':
        this.tone(1200, 260, 0.42, 'sine', 0.07);
        this.tone(600, 130, 0.42, 'triangle', 0.045, now + 0.05);
        break;
    }
  }

  startBgm(key: string): void {
    const ctx = this.ctx;
    if (!ctx) {
      this.bgmKey = key;
      return;
    }
    if (this.bgmKey === key && this.bgmTimer !== null) {
      this.bgmPaused = false;
      return;
    }
    this.stopBgm();
    this.bgmKey = key;
    this.bgmPaused = false;
    this.bgmStep = 0;
    this.bgmNextTime = ctx.currentTime + 0.08;
    if (ctx.state === 'suspended') void ctx.resume();
    this.bgmTimer = window.setInterval(() => this.schedule(), 90);
  }

  private schedule(): void {
    const ctx = this.ctx;
    if (!ctx || !this.bgmKey || this.bgmPaused) return;
    const def = BGM_DEFS[this.bgmKey] ?? BGM_DEFS.stage1;
    const stepDur = 60 / def.bpm / 4;
    let guard = 0;
    while (this.bgmNextTime < ctx.currentTime + 0.22 && guard++ < 8) {
      this.scheduleStep(def, this.bgmStep, this.bgmNextTime);
      this.bgmStep += 1;
      this.bgmNextTime += stepDur;
    }
  }

  private scaleNote(def: BgmDef, degree: number, octave: number): number {
    const oct = Math.floor(degree / 7);
    const idx = ((degree % 7) + 7) % 7;
    return this.midi(def.root + def.scale[idx] + 12 * (oct + octave));
  }

  private scheduleStep(def: BgmDef, step: number, t: number): void {
    const ctx = this.ctx;
    const dest = this.musicGain;
    if (!ctx || !dest) return;
    const bar = Math.floor(step / 16) % def.prog.length;
    const chord = def.prog[bar];
    const s = step % 16;
    const stepDur = 60 / def.bpm / 4;

    // Bass line
    const bassSteps = def.energy === 0 ? [0, 8] : [0, 3, 6, 8, 11, 14];
    if (bassSteps.includes(s)) {
      const deg = chord + (s === 6 || s === 14 ? 4 : 0);
      const f = this.scaleNote(def, deg, -1);
      this.tone(f, f, stepDur * 1.7, def.energy === 0 ? 'sine' : 'sawtooth', def.energy === 2 ? 0.1 : 0.075, t, dest, 420);
    }

    // Arpeggio / pulse
    const arpShape = [0, 2, 4, 2, 7, 4, 2, 4];
    const every = def.energy === 0 ? 2 : 1;
    if (s % every === 0) {
      const idx = Math.floor(s / every) % arpShape.length;
      const deg = chord + arpShape[idx];
      const f = this.scaleNote(def, deg, def.energy === 0 ? 0 : 1);
      this.tone(f, f, stepDur * (def.energy === 0 ? 2.8 : 1.2), def.wave, def.energy === 0 ? 0.04 : 0.032, t, dest, def.energy === 2 ? 2600 : 1800);
    }

    // Lead melody
    if (def.energy >= 1) {
      const lead = def.lead[step % def.lead.length];
      if (lead !== null && lead !== undefined) {
        const f = this.scaleNote(def, chord + lead, 1);
        const dur = stepDur * (def.energy === 2 ? 1.6 : 2.2);
        this.tone(f, f * 0.997, dur, 'triangle', 0.048, t, dest);
        this.tone(f * 2, f * 2, dur * 0.6, 'sine', 0.014, t, dest);
      }
    } else if (def.energy === 0 && s % 4 === 0) {
      const f = this.scaleNote(def, chord + 4, 0);
      this.tone(f, f, stepDur * 5, 'sine', 0.024, t, dest);
    }

    if (def.energy === 0) return;

    // Kick / snare / hats
    if (s === 0 || s === 8 || (def.energy === 2 && s === 10)) {
      this.tone(135, 42, 0.16, 'sine', 0.2, t, dest);
    }
    if (s === 4 || s === 12) {
      this.noise(0.11, 0.055, 'bandpass', 1900, 1300, t, 1.1, dest);
    }
    if (s % 2 === 1) {
      this.noise(0.035, 0.022, 'highpass', 7000, 7000, t, 0.8, dest);
    }
    if (def.energy === 2 && s % 4 === 2) {
      this.noise(0.05, 0.016, 'highpass', 5200, 5200, t, 0.8, dest);
    }
  }

  stopBgm(): void {
    if (this.bgmTimer !== null) {
      window.clearInterval(this.bgmTimer);
      this.bgmTimer = null;
    }
    this.bgmPaused = false;
  }

  pauseBgm(): void {
    this.bgmPaused = true;
  }

  resumeBgm(): void {
    const ctx = this.ctx;
    if (!ctx) return;
    this.bgmPaused = false;
    this.bgmNextTime = ctx.currentTime + 0.08;
  }

  /** Clears the current track and forgets the key, used when leaving gameplay. */
  clearBgm(): void {
    this.stopBgm();
    this.bgmKey = null;
  }

  /** Suspend the AudioContext when the page goes to background (battery + autoplay policy friendly). */
  suspendOutput(): void {
    try {
      if (this.ctx && this.ctx.state === 'running') void this.ctx.suspend();
    } catch {
      /* ignore */
    }
  }

  /** Resume the AudioContext when the page becomes visible again. */
  resumeOutput(): void {
    try {
      if (this.ctx && this.ctx.state === 'suspended') void this.ctx.resume();
    } catch {
      /* ignore */
    }
  }
}

export const audio = new AudioManager();
