import type { AircraftType } from './types';

// Procedural Web Audio API Synthesizer (Zero external audio files)
// Synthesizes propeller/piston drone OR twin-turbofan jet spool & roar, wind noise, stall horn, and flight cues.

export class FlightAudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;

  // Engine / Propeller nodes
  private engineOsc1: OscillatorNode | null = null;
  private engineOsc2: OscillatorNode | null = null;
  private propLfo: OscillatorNode | null = null;
  private propModGain: GainNode | null = null;
  private engineFilter: BiquadFilterNode | null = null;
  private engineGain: GainNode | null = null;

  // Twin-Turbofan Jet Engine nodes (AeroJet 737)
  private jetNoiseSource: AudioBufferSourceNode | null = null;
  private jetNoiseFilter: BiquadFilterNode | null = null;
  private jetNoiseGain: GainNode | null = null;
  private jetTurbineOsc1: OscillatorNode | null = null;
  private jetTurbineOsc2: OscillatorNode | null = null;
  private jetTurbineFilter: BiquadFilterNode | null = null;
  private jetTurbineGain: GainNode | null = null;

  // Wind noise nodes
  private windSource: AudioBufferSourceNode | null = null;
  private windFilter: BiquadFilterNode | null = null;
  private windGain: GainNode | null = null;

  // Stall warning horn nodes
  private stallOsc: OscillatorNode | null = null;
  private stallGain: GainNode | null = null;
  private stallPhase = 0;

  // Shared procedural noise buffer for wind, jet roar & crash impact bursts
  private noiseBuffer: AudioBuffer | null = null;

  private aircraftType: AircraftType = 'prop';
  private muted = false;
  private initialized = false;

  public unlock(): void {
    if (!this.initialized) {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;

      const ctx = new AudioCtx();
      this.ctx = ctx;

      const master = ctx.createGain();
      master.gain.value = this.muted ? 0 : 0.42;
      master.connect(ctx.destination);
      this.masterGain = master;

      // 1. Propeller / Piston Engine Drone
      const engFilter = ctx.createBiquadFilter();
      engFilter.type = 'lowpass';
      engFilter.frequency.value = 180;
      engFilter.Q.value = 1.4;

      const engGain = ctx.createGain();
      engGain.gain.value = 0.24;

      const osc1 = ctx.createOscillator();
      osc1.type = 'sawtooth';
      osc1.frequency.value = 46;

      const osc2 = ctx.createOscillator();
      osc2.type = 'triangle';
      osc2.frequency.value = 92;

      const osc2Gain = ctx.createGain();
      osc2Gain.gain.value = 0.5;

      // Blade-pass amplitude modulation (gives warm prop chug)
      const propLfo = ctx.createOscillator();
      propLfo.type = 'sine';
      propLfo.frequency.value = 18;
      const propModGain = ctx.createGain();
      propModGain.gain.value = 0.08;

      propLfo.connect(propModGain);
      propModGain.connect(engGain.gain);

      osc1.connect(engFilter);
      osc2.connect(osc2Gain);
      osc2Gain.connect(engFilter);
      engFilter.connect(engGain);
      engGain.connect(master);

      osc1.start();
      osc2.start();
      propLfo.start();

      this.engineOsc1 = osc1;
      this.engineOsc2 = osc2;
      this.propLfo = propLfo;
      this.propModGain = propModGain;
      this.engineFilter = engFilter;
      this.engineGain = engGain;

      // 2. Procedural Airspeed Wind Noise
      const bufferSize = ctx.sampleRate * 2;
      const noiseBuffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
      const output = noiseBuffer.getChannelData(0);
      let b0 = 0;
      let b1 = 0;
      let b2 = 0;
      for (let i = 0; i < bufferSize; i++) {
        const white = Math.random() * 2 - 1;
        b0 = 0.997 * b0 + white * 0.029;
        b1 = 0.985 * b1 + white * 0.032;
        b2 = 0.95 * b2 + white * 0.048;
        output[i] = (b0 + b1 + b2 + white * 0.12) * 0.65;
      }

      this.noiseBuffer = noiseBuffer;

      const windSrc = ctx.createBufferSource();
      windSrc.buffer = noiseBuffer;
      windSrc.loop = true;

      const windFilter = ctx.createBiquadFilter();
      windFilter.type = 'bandpass';
      windFilter.frequency.value = 380;
      windFilter.Q.value = 0.75;

      const windGain = ctx.createGain();
      windGain.gain.value = 0;

      windSrc.connect(windFilter);
      windFilter.connect(windGain);
      windGain.connect(master);
      windSrc.start();

      this.windSource = windSrc;
      this.windFilter = windFilter;
      this.windGain = windGain;

      // 2b. Twin-Turbofan Jet Engine Synth (deep jet exhaust roar + N1 compressor whine)
      const jetNoiseSrc = ctx.createBufferSource();
      jetNoiseSrc.buffer = noiseBuffer;
      jetNoiseSrc.loop = true;

      const jetNoiseFilter = ctx.createBiquadFilter();
      jetNoiseFilter.type = 'lowpass';
      jetNoiseFilter.frequency.value = 260;
      jetNoiseFilter.Q.value = 0.8;

      const jetNoiseGain = ctx.createGain();
      jetNoiseGain.gain.value = 0;

      jetNoiseSrc.connect(jetNoiseFilter);
      jetNoiseFilter.connect(jetNoiseGain);
      jetNoiseGain.connect(master);
      jetNoiseSrc.start();

      const jetTurbineOsc1 = ctx.createOscillator();
      jetTurbineOsc1.type = 'sine';
      jetTurbineOsc1.frequency.value = 320;

      const jetTurbineOsc2 = ctx.createOscillator();
      jetTurbineOsc2.type = 'triangle';
      jetTurbineOsc2.frequency.value = 644;

      const jetOsc2Mix = ctx.createGain();
      jetOsc2Mix.gain.value = 0.35;

      const jetTurbineFilter = ctx.createBiquadFilter();
      jetTurbineFilter.type = 'bandpass';
      jetTurbineFilter.frequency.value = 620;
      jetTurbineFilter.Q.value = 1.6;

      const jetTurbineGain = ctx.createGain();
      jetTurbineGain.gain.value = 0;

      jetTurbineOsc1.connect(jetTurbineFilter);
      jetTurbineOsc2.connect(jetOsc2Mix);
      jetOsc2Mix.connect(jetTurbineFilter);
      jetTurbineFilter.connect(jetTurbineGain);
      jetTurbineGain.connect(master);

      jetTurbineOsc1.start();
      jetTurbineOsc2.start();

      this.jetNoiseSource = jetNoiseSrc;
      this.jetNoiseFilter = jetNoiseFilter;
      this.jetNoiseGain = jetNoiseGain;
      this.jetTurbineOsc1 = jetTurbineOsc1;
      this.jetTurbineOsc2 = jetTurbineOsc2;
      this.jetTurbineFilter = jetTurbineFilter;
      this.jetTurbineGain = jetTurbineGain;

      // 3. Pulsed Aviation Stall Warning Horn
      const stallOsc = ctx.createOscillator();
      stallOsc.type = 'square';
      stallOsc.frequency.value = 840;

      const stallFilter = ctx.createBiquadFilter();
      stallFilter.type = 'bandpass';
      stallFilter.frequency.value = 920;
      stallFilter.Q.value = 2.2;

      const stallGain = ctx.createGain();
      stallGain.gain.value = 0;

      stallOsc.connect(stallFilter);
      stallFilter.connect(stallGain);
      stallGain.connect(master);
      stallOsc.start();

      this.stallOsc = stallOsc;
      this.stallGain = stallGain;

      this.initialized = true;
    }

    if (this.ctx && this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
  }

  public setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(muted ? 0 : 0.42, this.ctx.currentTime, 0.04);
    }
  }

  public setAircraftType(type: AircraftType): void {
    this.aircraftType = type;
  }

  public isMuted(): boolean {
    return this.muted;
  }

  public update(dt: number, engineRpm: number, airspeedKnots: number, isStalling: boolean, crashed = false): void {
    if (!this.initialized || !this.ctx || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;

    if (crashed) {
      this.engineGain?.gain.setTargetAtTime(0, now, 0.08);
      this.propModGain?.gain.setTargetAtTime(0, now, 0.08);
      this.jetNoiseGain?.gain.setTargetAtTime(0, now, 0.08);
      this.jetTurbineGain?.gain.setTargetAtTime(0, now, 0.08);
      this.windGain?.gain.setTargetAtTime(0, now, 0.12);
      this.stallGain?.gain.setTargetAtTime(0, now, 0.02);
      return;
    }

    if (this.aircraftType === 'f16') {
      // Silence propeller drone; synthesize sharp military F110 turbine + roaring afterburner
      this.engineGain?.gain.setTargetAtTime(0, now, 0.06);
      this.propModGain?.gain.setTargetAtTime(0, now, 0.06);

      const abBoost = Math.max(0, (engineRpm - 0.78) / 0.22);
      const n1Freq = 340 + engineRpm * 780 + Math.min(airspeedKnots, 380) * 0.22;
      this.jetTurbineOsc1?.frequency.setTargetAtTime(n1Freq, now, 0.06);
      this.jetTurbineOsc2?.frequency.setTargetAtTime(n1Freq * 2.018, now, 0.06);
      this.jetTurbineFilter?.frequency.setTargetAtTime(n1Freq * 1.55, now, 0.06);
      this.jetTurbineGain?.gain.setTargetAtTime(0.045 + engineRpm * 0.095, now, 0.06);

      this.jetNoiseFilter?.frequency.setTargetAtTime(220 + engineRpm * 720 + abBoost * 520, now, 0.06);
      this.jetNoiseGain?.gain.setTargetAtTime(0.16 + engineRpm * engineRpm * 0.34 + abBoost * 0.18, now, 0.06);
    } else if (this.aircraftType === 'jet737') {
      // Silence propeller drone; synthesize deep twin-turbofan exhaust roar + N1 spool whine
      this.engineGain?.gain.setTargetAtTime(0, now, 0.06);
      this.propModGain?.gain.setTargetAtTime(0, now, 0.06);

      const n1Freq = 260 + engineRpm * 620 + Math.min(airspeedKnots, 220) * 0.25;
      this.jetTurbineOsc1?.frequency.setTargetAtTime(n1Freq, now, 0.08);
      this.jetTurbineOsc2?.frequency.setTargetAtTime(n1Freq * 2.012, now, 0.08);
      this.jetTurbineFilter?.frequency.setTargetAtTime(n1Freq * 1.4, now, 0.08);
      this.jetTurbineGain?.gain.setTargetAtTime(0.035 + engineRpm * 0.085, now, 0.08);

      this.jetNoiseFilter?.frequency.setTargetAtTime(160 + engineRpm * 680, now, 0.08);
      this.jetNoiseGain?.gain.setTargetAtTime(0.14 + engineRpm * engineRpm * 0.34, now, 0.08);
    } else {
      // Silence turbofan path; drive warm propeller drone
      this.jetNoiseGain?.gain.setTargetAtTime(0, now, 0.06);
      this.jetTurbineGain?.gain.setTargetAtTime(0, now, 0.06);

      const baseFreq = 42 + engineRpm * 82 + Math.min(airspeedKnots, 140) * 0.08;
      this.engineOsc1?.frequency.setTargetAtTime(baseFreq, now, 0.05);
      this.engineOsc2?.frequency.setTargetAtTime(baseFreq * 1.995, now, 0.05);
      this.propLfo?.frequency.setTargetAtTime(16 + engineRpm * 42, now, 0.05);
      this.propModGain?.gain.setTargetAtTime(0.05 + engineRpm * 0.08, now, 0.05);
      this.engineFilter?.frequency.setTargetAtTime(150 + engineRpm * 520, now, 0.06);
      this.engineGain?.gain.setTargetAtTime(0.16 + engineRpm * 0.22, now, 0.06);
    }

    // Wind rush rises noticeably above ~35 knots
    const windDiv = this.aircraftType === 'f16' ? 290 : this.aircraftType === 'jet737' ? 185 : 115;
    const speedNorm = Math.max(0, Math.min(1, (airspeedKnots - 25) / windDiv));
    const windVol = speedNorm * speedNorm * 0.32;
    const windFreq = 320 + speedNorm * 980;
    this.windGain?.gain.setTargetAtTime(windVol, now, 0.08);
    this.windFilter?.frequency.setTargetAtTime(windFreq, now, 0.08);

    // Pulsed stall warning beep (~4.2 Hz cadence)
    if (isStalling) {
      this.stallPhase += dt * 4.2;
      const pulseOn = (this.stallPhase % 1) < 0.52;
      this.stallGain?.gain.setTargetAtTime(pulseOn ? 0.16 : 0, now, 0.015);
    } else {
      this.stallPhase = 0;
      this.stallGain?.gain.setTargetAtTime(0, now, 0.02);
    }
  }

  public playRingChime(): void {
    if (!this.ctx || !this.masterGain || this.muted || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;

    const notes = [587.33, 880]; // D5 -> A5 bright harmonic fifth
    notes.forEach((freq, idx) => {
      if (!this.ctx || !this.masterGain) return;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now + idx * 0.075);

      gain.gain.setValueAtTime(0.001, now + idx * 0.075);
      gain.gain.linearRampToValueAtTime(0.22, now + idx * 0.075 + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, now + idx * 0.075 + 0.38);

      osc.connect(gain);
      gain.connect(this.masterGain);
      osc.start(now + idx * 0.075);
      osc.stop(now + idx * 0.075 + 0.4);
    });
  }

  public playTouchdownThump(impactSpeedMs: number): void {
    if (!this.ctx || !this.masterGain || this.muted || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    const intensity = Math.min(1, Math.max(0.15, impactSpeedMs / 10));

    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(115, now);
    osc.frequency.exponentialRampToValueAtTime(34, now + 0.16);

    gain.gain.setValueAtTime(0.32 * intensity, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.18);

    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.2);
  }

  public playCrashImpact(isWater: boolean, intensity = 1): void {
    if (!this.ctx || !this.masterGain || this.muted || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    const amp = Math.min(1.2, Math.max(0.3, intensity));

    // Low-frequency structural boom / sub-impact
    const boomOsc = this.ctx.createOscillator();
    const boomGain = this.ctx.createGain();
    boomOsc.type = isWater ? 'sine' : 'sawtooth';
    boomOsc.frequency.setValueAtTime(isWater ? 95 : 135, now);
    boomOsc.frequency.exponentialRampToValueAtTime(22, now + (isWater ? 0.45 : 0.72));

    const boomFilter = this.ctx.createBiquadFilter();
    boomFilter.type = 'lowpass';
    boomFilter.frequency.setValueAtTime(isWater ? 260 : 380, now);

    boomGain.gain.setValueAtTime(0.65 * amp, now);
    boomGain.gain.exponentialRampToValueAtTime(0.001, now + (isWater ? 0.55 : 0.85));

    boomOsc.connect(boomFilter);
    boomFilter.connect(boomGain);
    boomGain.connect(this.masterGain);
    boomOsc.start(now);
    boomOsc.stop(now + 0.9);

    // Metallic crunch / explosion rumble or rushing water splash noise burst
    if (this.noiseBuffer) {
      const noise = this.ctx.createBufferSource();
      noise.buffer = this.noiseBuffer;

      const filter = this.ctx.createBiquadFilter();
      filter.type = isWater ? 'bandpass' : 'lowpass';
      filter.frequency.setValueAtTime(isWater ? 1100 : 1800, now);
      filter.frequency.exponentialRampToValueAtTime(isWater ? 340 : 180, now + 0.95);
      filter.Q.value = isWater ? 0.9 : 1.5;

      const nGain = this.ctx.createGain();
      nGain.gain.setValueAtTime(0.75 * amp, now);
      nGain.gain.exponentialRampToValueAtTime(0.001, now + (isWater ? 1.1 : 1.05));

      noise.connect(filter);
      filter.connect(nGain);
      nGain.connect(this.masterGain);
      noise.start(now);
      noise.stop(now + 1.15);
    }
  }

  public playClick(): void {
    if (!this.ctx || !this.masterGain || this.muted || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(640, now);
    osc.frequency.exponentialRampToValueAtTime(320, now + 0.045);

    gain.gain.setValueAtTime(0.12, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.05);

    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.055);
  }

  public playGearActuation(deploying: boolean): void {
    if (!this.ctx || !this.masterGain || this.muted || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;

    // Low hydraulic actuator motor whirr
    const whirr = this.ctx.createOscillator();
    const whirrFilter = this.ctx.createBiquadFilter();
    const whirrGain = this.ctx.createGain();
    whirr.type = 'sawtooth';
    whirr.frequency.setValueAtTime(deploying ? 155 : 210, now);
    whirr.frequency.linearRampToValueAtTime(deploying ? 115 : 255, now + 0.72);
    whirrFilter.type = 'bandpass';
    whirrFilter.frequency.value = 340;
    whirrFilter.Q.value = 2.0;

    whirrGain.gain.setValueAtTime(0.001, now);
    whirrGain.gain.linearRampToValueAtTime(0.11, now + 0.08);
    whirrGain.gain.setValueAtTime(0.11, now + 0.62);
    whirrGain.gain.exponentialRampToValueAtTime(0.001, now + 0.78);

    whirr.connect(whirrFilter);
    whirrFilter.connect(whirrGain);
    whirrGain.connect(this.masterGain);
    whirr.start(now);
    whirr.stop(now + 0.8);

    // Mechanical uplock / downlock clunk at end of stroke
    const clunk = this.ctx.createOscillator();
    const clunkGain = this.ctx.createGain();
    clunk.type = 'triangle';
    clunk.frequency.setValueAtTime(deploying ? 98 : 122, now + 0.7);
    clunk.frequency.exponentialRampToValueAtTime(38, now + 0.84);
    clunkGain.gain.setValueAtTime(0.001, now + 0.69);
    clunkGain.gain.linearRampToValueAtTime(0.24, now + 0.71);
    clunkGain.gain.exponentialRampToValueAtTime(0.001, now + 0.86);

    clunk.connect(clunkGain);
    clunkGain.connect(this.masterGain);
    clunk.start(now + 0.69);
    clunk.stop(now + 0.88);
  }

  public playRocketLaunch(): void {
    if (!this.ctx || !this.masterGain || this.muted || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;

    // Sharp rail ignition thump
    const pop = this.ctx.createOscillator();
    const popGain = this.ctx.createGain();
    pop.type = 'triangle';
    pop.frequency.setValueAtTime(185, now);
    pop.frequency.exponentialRampToValueAtTime(48, now + 0.14);
    popGain.gain.setValueAtTime(0.32, now);
    popGain.gain.exponentialRampToValueAtTime(0.001, now + 0.16);
    pop.connect(popGain);
    popGain.connect(this.masterGain);
    pop.start(now);
    pop.stop(now + 0.18);

    // Solid-motor roaring whoosh sweep
    if (this.noiseBuffer) {
      const noise = this.ctx.createBufferSource();
      noise.buffer = this.noiseBuffer;

      const filter = this.ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.setValueAtTime(1450, now);
      filter.frequency.exponentialRampToValueAtTime(340, now + 0.72);
      filter.Q.value = 0.85;

      const gain = this.ctx.createGain();
      gain.gain.setValueAtTime(0.01, now);
      gain.gain.linearRampToValueAtTime(0.46, now + 0.035);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.76);

      noise.connect(filter);
      filter.connect(gain);
      gain.connect(this.masterGain);
      noise.start(now);
      noise.stop(now + 0.8);
    }
  }

  public playCannonShot(): void {
    if (!this.ctx || !this.masterGain || this.muted || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;

    // Punchy 20mm Vulcan rotary cannon bark
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(210 + Math.random() * 25, now);
    osc.frequency.exponentialRampToValueAtTime(62, now + 0.048);

    gain.gain.setValueAtTime(0.24, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.052);

    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.056);

    if (this.noiseBuffer) {
      const n = this.ctx.createBufferSource();
      n.buffer = this.noiseBuffer;
      const f = this.ctx.createBiquadFilter();
      f.type = 'bandpass';
      f.frequency.value = 1200;
      f.Q.value = 1.2;
      const ng = this.ctx.createGain();
      ng.gain.setValueAtTime(0.22, now);
      ng.gain.exponentialRampToValueAtTime(0.001, now + 0.045);
      n.connect(f);
      f.connect(ng);
      ng.connect(this.masterGain);
      n.start(now);
      n.stop(now + 0.05);
    }
  }

  public playExplosion(isWater: boolean, intensity = 1): void {
    if (!this.ctx || !this.masterGain || this.muted || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    const amp = Math.min(1.15, Math.max(0.14, intensity));

    const boom = this.ctx.createOscillator();
    const boomFilter = this.ctx.createBiquadFilter();
    const boomGain = this.ctx.createGain();
    boom.type = isWater ? 'sine' : 'sawtooth';
    boom.frequency.setValueAtTime(isWater ? 90 : 120, now);
    boom.frequency.exponentialRampToValueAtTime(24, now + (isWater ? 0.42 : 0.68));
    boomFilter.type = 'lowpass';
    boomFilter.frequency.setValueAtTime(isWater ? 240 : 340, now);

    boomGain.gain.setValueAtTime(0.58 * amp, now);
    boomGain.gain.exponentialRampToValueAtTime(0.001, now + (isWater ? 0.5 : 0.78));

    boom.connect(boomFilter);
    boomFilter.connect(boomGain);
    boomGain.connect(this.masterGain);
    boom.start(now);
    boom.stop(now + 0.82);

    if (this.noiseBuffer) {
      const noise = this.ctx.createBufferSource();
      noise.buffer = this.noiseBuffer;
      const filter = this.ctx.createBiquadFilter();
      filter.type = isWater ? 'bandpass' : 'lowpass';
      filter.frequency.setValueAtTime(isWater ? 1100 : 1550, now);
      filter.frequency.exponentialRampToValueAtTime(isWater ? 320 : 160, now + 0.88);
      filter.Q.value = isWater ? 0.85 : 1.3;

      const nGain = this.ctx.createGain();
      nGain.gain.setValueAtTime(0.68 * amp, now);
      nGain.gain.exponentialRampToValueAtTime(0.001, now + 0.92);

      noise.connect(filter);
      filter.connect(nGain);
      nGain.connect(this.masterGain);
      noise.start(now);
      noise.stop(now + 0.96);
    }
  }

  public playReload(): void {
    if (!this.ctx || !this.masterGain || this.muted || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    const tones = [420, 630];
    tones.forEach((freq, idx) => {
      if (!this.ctx || !this.masterGain) return;
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, now + idx * 0.09);
      g.gain.setValueAtTime(0.16, now + idx * 0.09);
      g.gain.exponentialRampToValueAtTime(0.001, now + idx * 0.09 + 0.14);
      osc.connect(g);
      g.connect(this.masterGain);
      osc.start(now + idx * 0.09);
      osc.stop(now + idx * 0.09 + 0.16);
    });
  }

  public dispose(): void {
    try {
      this.engineOsc1?.stop();
      this.engineOsc2?.stop();
      this.propLfo?.stop();
      this.jetNoiseSource?.stop();
      this.jetTurbineOsc1?.stop();
      this.jetTurbineOsc2?.stop();
      this.windSource?.stop();
      this.stallOsc?.stop();
    } catch {
      // Ignore already stopped oscillators
    }
    if (this.ctx) {
      void this.ctx.close();
      this.ctx = null;
    }
    this.initialized = false;
  }
}
