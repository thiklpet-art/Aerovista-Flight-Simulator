import type { AircraftType, CameraMode } from './types';

// Procedural Web Audio API Synthesizer (Zero external audio files)
// Synthesizes:
//  - SkyTourer Prop: warm piston drone with blade-pass modulation
//  - AeroJet 737: authentic CFM56-7B twin high-bypass turbofan (dual-spool N1/N2 lag,
//    detuned twin-engine supersonic fan-tip "buzzsaw", 24-blade N1 BPF whine, N2 core whistle,
//    dual-band jet exhaust + thrust reverser roar, cockpit avionics/packs hum, Boeing stick shaker,
//    tarmac rolling rumble, tire chirp touchdown, heavy hydraulic gear & flap jackscrew whirr)
//  - Viper F-16: sharp military F110 turbine + roaring afterburner + ordnance audio

export interface AudioUpdateState {
  dt: number;
  engineRpm: number;
  airspeedKnots: number;
  isStalling: boolean;
  crashed?: boolean;
  onGround?: boolean;
  brakesActive?: boolean;
  cameraMode?: CameraMode;
}

function makeSoftClipCurve(drive = 2.4): Float32Array<ArrayBuffer> {
  const samples = 256;
  const curve = new Float32Array(new ArrayBuffer(samples * 4));
  for (let i = 0; i < samples; i++) {
    const x = (i * 2) / (samples - 1) - 1;
    curve[i] = Math.tanh(x * drive);
  }
  return curve;
}

export class FlightAudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private compressor: DynamicsCompressorNode | null = null;

  // 1. SkyTourer Propeller / Piston Engine nodes
  private engineOsc1: OscillatorNode | null = null;
  private engineOsc2: OscillatorNode | null = null;
  private propLfo: OscillatorNode | null = null;
  private propModGain: GainNode | null = null;
  private engineFilter: BiquadFilterNode | null = null;
  private engineGain: GainNode | null = null;

  // 2. Viper F-16 Military Jet nodes
  private f16NoiseSource: AudioBufferSourceNode | null = null;
  private f16NoiseFilter: BiquadFilterNode | null = null;
  private f16NoiseGain: GainNode | null = null;
  private f16TurbineOsc1: OscillatorNode | null = null;
  private f16TurbineOsc2: OscillatorNode | null = null;
  private f16TurbineFilter: BiquadFilterNode | null = null;
  private f16TurbineGain: GainNode | null = null;

  // 3. AeroJet 737 (CFM56-7B Twin High-Bypass Turbofan) multi-layer engine graph
  private b737CabinFilter: BiquadFilterNode | null = null;
  private b737MasterGain: GainNode | null = null;

  // 3a. Twin-engine detuned supersonic fan-tip "buzzsaw" (>55% N1)
  private b737BuzzOscL: OscillatorNode | null = null;
  private b737BuzzOscR: OscillatorNode | null = null;
  private b737BuzzFilter: BiquadFilterNode | null = null;
  private b737BuzzGain: GainNode | null = null;

  // 3b. Twin-engine N1 24-blade fan BPF whine + harmonic
  private b737FanOscL: OscillatorNode | null = null;
  private b737FanOscR: OscillatorNode | null = null;
  private b737FanHarmOsc: OscillatorNode | null = null;
  private b737FanFilter: BiquadFilterNode | null = null;
  private b737FanGain: GainNode | null = null;

  // 3c. High-pressure N2 core turbine spool whine
  private b737CoreOsc: OscillatorNode | null = null;
  private b737CoreFilter: BiquadFilterNode | null = null;
  private b737CoreGain: GainNode | null = null;

  // 3d. Dual-band jet exhaust (sub-bass core rumble + high-bypass airflow / thrust reverser)
  private b737SubNoiseSrc: AudioBufferSourceNode | null = null;
  private b737SubNoiseFilter: BiquadFilterNode | null = null;
  private b737SubNoiseGain: GainNode | null = null;
  private b737BypassNoiseSrc: AudioBufferSourceNode | null = null;
  private b737BypassNoiseFilter: BiquadFilterNode | null = null;
  private b737BypassNoiseGain: GainNode | null = null;

  // 3e. Boeing 737 Cockpit Avionics Cooling Fan + Air Conditioning Packs + 400Hz AC Bus hum
  private b737PacksNoiseSrc: AudioBufferSourceNode | null = null;
  private b737PacksGain: GainNode | null = null;
  private b737BusOsc: OscillatorNode | null = null;
  private b737BusGain: GainNode | null = null;

  // 3f. Boeing 737 Mechanical Stick Shaker (16.5 Hz rattling stall warning)
  private b737ShakerOsc: OscillatorNode | null = null;
  private b737ShakerNoiseSrc: AudioBufferSourceNode | null = null;
  private b737ShakerGain: GainNode | null = null;
  private shakerPhase = 0;

  // 4. Shared Airspeed Wind & Ground Tarmac Rolling Rumble
  private windSource: AudioBufferSourceNode | null = null;
  private windFilter: BiquadFilterNode | null = null;
  private windGain: GainNode | null = null;

  private rollSource: AudioBufferSourceNode | null = null;
  private rollFilter: BiquadFilterNode | null = null;
  private rollGain: GainNode | null = null;
  private rollJointPhase = 0;

  // 4b. Ambient Rain Patter / Storm Shower Layer
  private rainSource: AudioBufferSourceNode | null = null;
  private rainFilter: BiquadFilterNode | null = null;
  private rainGain: GainNode | null = null;

  // 5. Standard Pulsed Stall Warning Horn (Prop & F-16)
  private stallOsc: OscillatorNode | null = null;
  private stallGain: GainNode | null = null;
  private stallPhase = 0;

  // Dual-spool acoustic inertia state for realistic CFM56-7B N1/N2 spooling
  private b737N1 = 0.21;
  private b737N2 = 0.61;
  private b737Reverser = 0;

  // Shared procedural pink/brown noise buffer
  private noiseBuffer: AudioBuffer | null = null;

  private aircraftType: AircraftType = 'prop';
  private muted = false;
  private initialized = false;

  public unlock(): void {
    if (!this.initialized) {
      const AudioCtx =
        window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;

      const ctx = new AudioCtx();
      this.ctx = ctx;

      // Broadcast soft-limiting compressor on master bus to guarantee crisp, clip-free headroom
      const compressor = ctx.createDynamicsCompressor();
      compressor.threshold.value = -10;
      compressor.knee.value = 14;
      compressor.ratio.value = 4;
      compressor.attack.value = 0.005;
      compressor.release.value = 0.14;
      compressor.connect(ctx.destination);
      this.compressor = compressor;

      const master = ctx.createGain();
      master.gain.value = this.muted ? 0 : 0.46;
      master.connect(compressor);
      this.masterGain = master;

      // Shared rich pink-brown noise buffer (3 seconds looped seamlessly)
      const bufferSize = ctx.sampleRate * 3;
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
        output[i] = (b0 + b1 + b2 + white * 0.14) * 0.64;
      }
      this.noiseBuffer = noiseBuffer;

      // ================================================================
      // 1. SkyTourer Propeller / Piston Engine Drone
      // ================================================================
      const engFilter = ctx.createBiquadFilter();
      engFilter.type = 'lowpass';
      engFilter.frequency.value = 180;
      engFilter.Q.value = 1.4;

      const engGain = ctx.createGain();
      engGain.gain.value = 0;

      const osc1 = ctx.createOscillator();
      osc1.type = 'sawtooth';
      osc1.frequency.value = 46;

      const osc2 = ctx.createOscillator();
      osc2.type = 'triangle';
      osc2.frequency.value = 92;

      const osc2Gain = ctx.createGain();
      osc2Gain.gain.value = 0.5;

      const propLfo = ctx.createOscillator();
      propLfo.type = 'sine';
      propLfo.frequency.value = 18;
      const propModGain = ctx.createGain();
      propModGain.gain.value = 0;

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

      // ================================================================
      // 2. Viper F-16 F110 Military Afterburning Jet Synth
      // ================================================================
      const f16NoiseSrc = ctx.createBufferSource();
      f16NoiseSrc.buffer = noiseBuffer;
      f16NoiseSrc.loop = true;

      const f16NoiseFilter = ctx.createBiquadFilter();
      f16NoiseFilter.type = 'lowpass';
      f16NoiseFilter.frequency.value = 260;
      f16NoiseFilter.Q.value = 0.8;

      const f16NoiseGain = ctx.createGain();
      f16NoiseGain.gain.value = 0;

      f16NoiseSrc.connect(f16NoiseFilter);
      f16NoiseFilter.connect(f16NoiseGain);
      f16NoiseGain.connect(master);
      f16NoiseSrc.start();

      const f16TurbineOsc1 = ctx.createOscillator();
      f16TurbineOsc1.type = 'sine';
      f16TurbineOsc1.frequency.value = 340;

      const f16TurbineOsc2 = ctx.createOscillator();
      f16TurbineOsc2.type = 'triangle';
      f16TurbineOsc2.frequency.value = 686;

      const f16Osc2Mix = ctx.createGain();
      f16Osc2Mix.gain.value = 0.35;

      const f16TurbineFilter = ctx.createBiquadFilter();
      f16TurbineFilter.type = 'bandpass';
      f16TurbineFilter.frequency.value = 620;
      f16TurbineFilter.Q.value = 1.6;

      const f16TurbineGain = ctx.createGain();
      f16TurbineGain.gain.value = 0;

      f16TurbineOsc1.connect(f16TurbineFilter);
      f16TurbineOsc2.connect(f16Osc2Mix);
      f16Osc2Mix.connect(f16TurbineFilter);
      f16TurbineFilter.connect(f16TurbineGain);
      f16TurbineGain.connect(master);

      f16TurbineOsc1.start();
      f16TurbineOsc2.start();

      this.f16NoiseSource = f16NoiseSrc;
      this.f16NoiseFilter = f16NoiseFilter;
      this.f16NoiseGain = f16NoiseGain;
      this.f16TurbineOsc1 = f16TurbineOsc1;
      this.f16TurbineOsc2 = f16TurbineOsc2;
      this.f16TurbineFilter = f16TurbineFilter;
      this.f16TurbineGain = f16TurbineGain;

      // ================================================================
      // 3. AeroJet 737 — Authentic CFM56-7B Twin High-Bypass Turbofan
      // ================================================================
      const b737CabinFilter = ctx.createBiquadFilter();
      b737CabinFilter.type = 'lowpass';
      b737CabinFilter.frequency.value = 9500;
      b737CabinFilter.Q.value = 0.65;

      const b737MasterGain = ctx.createGain();
      b737MasterGain.gain.value = 0;
      b737CabinFilter.connect(b737MasterGain);
      b737MasterGain.connect(master);

      this.b737CabinFilter = b737CabinFilter;
      this.b737MasterGain = b737MasterGain;

      // 3a. Iconic CFM56-7B Supersonic Fan-Tip "Buzzsaw" (Detuned Engine #1 & #2)
      const buzzOscL = ctx.createOscillator();
      buzzOscL.type = 'sawtooth';
      buzzOscL.frequency.value = 54;

      const buzzOscR = ctx.createOscillator();
      buzzOscR.type = 'sawtooth';
      buzzOscR.frequency.value = 54.52; // ~0.95% twin-engine N1 beat

      const buzzShaper = ctx.createWaveShaper();
      buzzShaper.curve = makeSoftClipCurve(2.6);
      buzzShaper.oversample = '2x';

      const buzzFilter = ctx.createBiquadFilter();
      buzzFilter.type = 'bandpass';
      buzzFilter.frequency.value = 240;
      buzzFilter.Q.value = 1.15;

      const buzzGain = ctx.createGain();
      buzzGain.gain.value = 0;

      buzzOscL.connect(buzzShaper);
      buzzOscR.connect(buzzShaper);
      buzzShaper.connect(buzzFilter);
      buzzFilter.connect(buzzGain);
      buzzGain.connect(b737CabinFilter);

      buzzOscL.start();
      buzzOscR.start();

      this.b737BuzzOscL = buzzOscL;
      this.b737BuzzOscR = buzzOscR;
      this.b737BuzzFilter = buzzFilter;
      this.b737BuzzGain = buzzGain;

      // 3b. Twin-Engine 24-Blade N1 Fan BPF Whine (Left + Right detuned + soft 2nd harmonic)
      const fanOscL = ctx.createOscillator();
      fanOscL.type = 'sine';
      fanOscL.frequency.value = 435;

      const fanOscR = ctx.createOscillator();
      fanOscR.type = 'sine';
      fanOscR.frequency.value = 438.5;

      const fanHarmOsc = ctx.createOscillator();
      fanHarmOsc.type = 'triangle';
      fanHarmOsc.frequency.value = 870;

      const fanHarmMix = ctx.createGain();
      fanHarmMix.gain.value = 0.24;

      const fanFilter = ctx.createBiquadFilter();
      fanFilter.type = 'bandpass';
      fanFilter.frequency.value = 600;
      fanFilter.Q.value = 2.4;

      const fanGain = ctx.createGain();
      fanGain.gain.value = 0;

      fanOscL.connect(fanFilter);
      fanOscR.connect(fanFilter);
      fanHarmOsc.connect(fanHarmMix);
      fanHarmMix.connect(fanFilter);
      fanFilter.connect(fanGain);
      fanGain.connect(b737CabinFilter);

      fanOscL.start();
      fanOscR.start();
      fanHarmOsc.start();

      this.b737FanOscL = fanOscL;
      this.b737FanOscR = fanOscR;
      this.b737FanHarmOsc = fanHarmOsc;
      this.b737FanFilter = fanFilter;
      this.b737FanGain = fanGain;

      // 3c. High-Pressure N2 Core Spool Whistle
      const coreOsc = ctx.createOscillator();
      coreOsc.type = 'sine';
      coreOsc.frequency.value = 1280;

      const coreFilter = ctx.createBiquadFilter();
      coreFilter.type = 'bandpass';
      coreFilter.frequency.value = 1450;
      coreFilter.Q.value = 3.1;

      const coreGain = ctx.createGain();
      coreGain.gain.value = 0;

      coreOsc.connect(coreFilter);
      coreFilter.connect(coreGain);
      coreGain.connect(b737CabinFilter);
      coreOsc.start();

      this.b737CoreOsc = coreOsc;
      this.b737CoreFilter = coreFilter;
      this.b737CoreGain = coreGain;

      // 3d. Dual-Band Exhaust Roar (Deep Sub-Bass Core Rumble + Bypass Air / Thrust Reverser)
      const subNoiseSrc = ctx.createBufferSource();
      subNoiseSrc.buffer = noiseBuffer;
      subNoiseSrc.loop = true;

      const subNoiseFilter = ctx.createBiquadFilter();
      subNoiseFilter.type = 'lowpass';
      subNoiseFilter.frequency.value = 125;
      subNoiseFilter.Q.value = 0.7;

      const subNoiseGain = ctx.createGain();
      subNoiseGain.gain.value = 0;

      subNoiseSrc.connect(subNoiseFilter);
      subNoiseFilter.connect(subNoiseGain);
      subNoiseGain.connect(b737CabinFilter);
      subNoiseSrc.start();

      const bypassNoiseSrc = ctx.createBufferSource();
      bypassNoiseSrc.buffer = noiseBuffer;
      bypassNoiseSrc.loop = true;

      const bypassNoiseFilter = ctx.createBiquadFilter();
      bypassNoiseFilter.type = 'bandpass';
      bypassNoiseFilter.frequency.value = 480;
      bypassNoiseFilter.Q.value = 0.62;

      const bypassNoiseGain = ctx.createGain();
      bypassNoiseGain.gain.value = 0;

      bypassNoiseSrc.connect(bypassNoiseFilter);
      bypassNoiseFilter.connect(bypassNoiseGain);
      bypassNoiseGain.connect(b737CabinFilter);
      bypassNoiseSrc.start(0, 0.7); // phase-offset start from sub-bass loop

      this.b737SubNoiseSrc = subNoiseSrc;
      this.b737SubNoiseFilter = subNoiseFilter;
      this.b737SubNoiseGain = subNoiseGain;
      this.b737BypassNoiseSrc = bypassNoiseSrc;
      this.b737BypassNoiseFilter = bypassNoiseFilter;
      this.b737BypassNoiseGain = bypassNoiseGain;

      // 3e. Boeing 737 Flight-Deck Avionics Fans & Air-Conditioning Packs + 400Hz AC Bus Hum
      const packsSrc = ctx.createBufferSource();
      packsSrc.buffer = noiseBuffer;
      packsSrc.loop = true;

      const packsFilter = ctx.createBiquadFilter();
      packsFilter.type = 'bandpass';
      packsFilter.frequency.value = 440;
      packsFilter.Q.value = 0.9;

      const packsGain = ctx.createGain();
      packsGain.gain.value = 0;

      packsSrc.connect(packsFilter);
      packsFilter.connect(packsGain);
      packsGain.connect(master);
      packsSrc.start(0, 1.4);

      const busOsc = ctx.createOscillator();
      busOsc.type = 'sine';
      busOsc.frequency.value = 400; // Authentic 400 Hz aircraft AC electrical system hum
      const busGain = ctx.createGain();
      busGain.gain.value = 0;
      busOsc.connect(busGain);
      busGain.connect(master);
      busOsc.start();

      this.b737PacksNoiseSrc = packsSrc;
      this.b737PacksGain = packsGain;
      this.b737BusOsc = busOsc;
      this.b737BusGain = busGain;

      // 3f. Boeing 737 Mechanical Stick Shaker (rapid 16.5 Hz rattling clatter)
      const shakerOsc = ctx.createOscillator();
      shakerOsc.type = 'triangle';
      shakerOsc.frequency.value = 135;

      const shakerNoise = ctx.createBufferSource();
      shakerNoise.buffer = noiseBuffer;
      shakerNoise.loop = true;

      const shakerFilter = ctx.createBiquadFilter();
      shakerFilter.type = 'bandpass';
      shakerFilter.frequency.value = 260;
      shakerFilter.Q.value = 1.4;

      const shakerGain = ctx.createGain();
      shakerGain.gain.value = 0;

      shakerOsc.connect(shakerFilter);
      shakerNoise.connect(shakerFilter);
      shakerFilter.connect(shakerGain);
      shakerGain.connect(master);
      shakerOsc.start();
      shakerNoise.start(0, 0.3);

      this.b737ShakerOsc = shakerOsc;
      this.b737ShakerNoiseSrc = shakerNoise;
      this.b737ShakerGain = shakerGain;

      // ================================================================
      // 4. Airspeed Wind Rush & Runway Tarmac Tire Rolling Rumble
      // ================================================================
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

      const rollSrc = ctx.createBufferSource();
      rollSrc.buffer = noiseBuffer;
      rollSrc.loop = true;

      const rollFilter = ctx.createBiquadFilter();
      rollFilter.type = 'lowpass';
      rollFilter.frequency.value = 120;
      rollFilter.Q.value = 1.1;

      const rollGain = ctx.createGain();
      rollGain.gain.value = 0;

      rollSrc.connect(rollFilter);
      rollFilter.connect(rollGain);
      rollGain.connect(master);
      rollSrc.start(0, 1.9);

      this.rollSource = rollSrc;
      this.rollFilter = rollFilter;
      this.rollGain = rollGain;

      // 4b. Ambient Weather Rain Shower & Cockpit Canopy Rain Patter
      const rainSrc = ctx.createBufferSource();
      rainSrc.buffer = noiseBuffer;
      rainSrc.loop = true;

      const rainFilter = ctx.createBiquadFilter();
      rainFilter.type = 'bandpass';
      rainFilter.frequency.value = 1450;
      rainFilter.Q.value = 0.55;

      const rainGain = ctx.createGain();
      rainGain.gain.value = 0;

      rainSrc.connect(rainFilter);
      rainFilter.connect(rainGain);
      rainGain.connect(master);
      rainSrc.start(0, 0.7);

      this.rainSource = rainSrc;
      this.rainFilter = rainFilter;
      this.rainGain = rainGain;

      // ================================================================
      // 5. Standard Pulsed Stall Warning Horn (SkyTourer Prop & F-16)
      // ================================================================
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
      this.masterGain.gain.setTargetAtTime(muted ? 0 : 0.46, this.ctx.currentTime, 0.04);
    }
  }

  public setAircraftType(type: AircraftType): void {
    this.aircraftType = type;
  }

  public isMuted(): boolean {
    return this.muted;
  }

  public update(
    dt: number,
    engineRpm: number,
    airspeedKnots: number,
    isStalling: boolean,
    crashed = false,
    onGround = false,
    brakesActive = false,
    cameraMode: CameraMode = 'chase',
    rainIntensity = 0,
  ): void {
    if (!this.initialized || !this.ctx || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;

    // Rain patter & storm ambience continues naturally even after crash or on ground
    const rainClamped = Math.max(0, Math.min(1, rainIntensity));
    if (rainClamped > 0.015) {
      const isCockpitNow = cameraMode === 'cockpit';
      const rainFreq = isCockpitNow ? 1850 + rainClamped * 900 : 950 + rainClamped * 1150;
      const rainVol = (isCockpitNow ? 0.24 : 0.19) * Math.pow(rainClamped, 1.15);
      this.rainFilter?.frequency.setTargetAtTime(rainFreq, now, 0.08);
      this.rainGain?.gain.setTargetAtTime(rainVol, now, 0.08);
    } else {
      this.rainGain?.gain.setTargetAtTime(0, now, 0.1);
    }

    if (crashed) {
      this.engineGain?.gain.setTargetAtTime(0, now, 0.08);
      this.propModGain?.gain.setTargetAtTime(0, now, 0.08);
      this.f16NoiseGain?.gain.setTargetAtTime(0, now, 0.08);
      this.f16TurbineGain?.gain.setTargetAtTime(0, now, 0.08);
      this.b737MasterGain?.gain.setTargetAtTime(0, now, 0.1);
      this.b737PacksGain?.gain.setTargetAtTime(0, now, 0.08);
      this.b737BusGain?.gain.setTargetAtTime(0, now, 0.08);
      this.b737ShakerGain?.gain.setTargetAtTime(0, now, 0.02);
      this.windGain?.gain.setTargetAtTime(0, now, 0.12);
      this.rollGain?.gain.setTargetAtTime(0, now, 0.06);
      this.stallGain?.gain.setTargetAtTime(0, now, 0.02);
      return;
    }

    const isCockpit = cameraMode === 'cockpit';

    if (this.aircraftType === 'jet737') {
      // Silence Prop and F-16 engines
      this.engineGain?.gain.setTargetAtTime(0, now, 0.06);
      this.propModGain?.gain.setTargetAtTime(0, now, 0.06);
      this.f16NoiseGain?.gain.setTargetAtTime(0, now, 0.06);
      this.f16TurbineGain?.gain.setTargetAtTime(0, now, 0.06);

      // Authentic Boeing 737 Thrust Reverser engagement during braking rollout > 22 kt
      const wantReverser = onGround && brakesActive && airspeedKnots > 22 ? 1 : 0;
      this.b737Reverser += (wantReverser - this.b737Reverser) * Math.min(1, dt * 3.8);

      // Realistic CFM56-7B Dual-Spool N1 (21% idle -> 98% TO/GA) & N2 (61% idle -> 100%)
      const effectiveThrottle = Math.max(engineRpm, this.b737Reverser * 0.76);
      const targetN1 = 0.21 + effectiveThrottle * 0.77;
      const targetN2 = 0.61 + Math.pow(effectiveThrottle, 0.75) * 0.39;

      // Heavy N1 fan spools slower than high-pressure N2 core
      this.b737N1 += (targetN1 - this.b737N1) * Math.min(1, dt * 2.4);
      this.b737N2 += (targetN2 - this.b737N2) * Math.min(1, dt * 4.5);

      const n1 = this.b737N1;
      const n2 = this.b737N2;

      // CFM56-7B shaft speed: ~5,175 RPM at 100% N1 => 86.25 Hz shaft RPS; 24 fan blades
      const n1Rps = n1 * 86.25;
      const bpfHz = n1Rps * 24; // ~435 Hz idle -> ~2,020 Hz TO/GA

      // Acoustic perspective: warm pressurized cockpit vs wide-open exterior chase
      this.b737CabinFilter?.frequency.setTargetAtTime(isCockpit ? 2150 : 10800, now, 0.08);
      this.b737MasterGain?.gain.setTargetAtTime(isCockpit ? 0.78 : 0.96, now, 0.08);

      // Layer A: Iconic CFM56-7B supersonic fan-tip "buzzsaw" (> 52% N1, detuned Left/Right)
      const buzzCurve = Math.max(0, Math.min(1, (n1 - 0.48) / 0.42));
      const buzzGainVal = buzzCurve * buzzCurve * (isCockpit ? 0.26 : 0.22);
      const buzzFreqL = Math.max(38, n1Rps * 1.0);
      const buzzFreqR = buzzFreqL * 1.0092; // Subtle ~0.92% twin-engine acoustic beating
      this.b737BuzzOscL?.frequency.setTargetAtTime(buzzFreqL, now, 0.07);
      this.b737BuzzOscR?.frequency.setTargetAtTime(buzzFreqR, now, 0.07);
      this.b737BuzzFilter?.frequency.setTargetAtTime(145 + buzzCurve * 310, now, 0.07);
      this.b737BuzzGain?.gain.setTargetAtTime(buzzGainVal, now, 0.07);

      // Layer B: 24-Blade N1 Fan BPF Whine (peaks noticeably during spool-up & approach)
      const fanPresence = 0.28 + Math.sin(Math.min(1, (n1 - 0.18) / 0.82) * Math.PI * 0.85) * 0.72;
      const fanGainVal = (0.022 + fanPresence * 0.078) * (isCockpit ? 0.72 : 1.05);
      this.b737FanOscL?.frequency.setTargetAtTime(bpfHz, now, 0.06);
      this.b737FanOscR?.frequency.setTargetAtTime(bpfHz * 1.0068, now, 0.06);
      this.b737FanHarmOsc?.frequency.setTargetAtTime(bpfHz * 2.0, now, 0.06);
      this.b737FanFilter?.frequency.setTargetAtTime(bpfHz * 1.12, now, 0.06);
      this.b737FanGain?.gain.setTargetAtTime(fanGainVal, now, 0.06);

      // Layer C: High-Pressure N2 Core Spool Whistle
      const coreFreq = 920 + (n2 - 0.55) * 3200;
      this.b737CoreOsc?.frequency.setTargetAtTime(coreFreq, now, 0.05);
      this.b737CoreFilter?.frequency.setTargetAtTime(coreFreq * 1.04, now, 0.05);
      this.b737CoreGain?.gain.setTargetAtTime((0.014 + (n2 - 0.55) * 0.042) * (isCockpit ? 0.55 : 0.9), now, 0.06);

      // Layer D: Sub-Bass Core Exhaust Rumble + High-Bypass Airflow / Reverse Thrust Surge
      const powerSq = Math.max(0, (n1 - 0.18) / 0.82);
      const revBoost = this.b737Reverser;
      this.b737SubNoiseFilter?.frequency.setTargetAtTime(92 + powerSq * 135 + revBoost * 80, now, 0.08);
      this.b737SubNoiseGain?.gain.setTargetAtTime(0.16 + powerSq * powerSq * 0.42 + revBoost * 0.24, now, 0.08);

      this.b737BypassNoiseFilter?.frequency.setTargetAtTime(340 + powerSq * 820 + revBoost * 460, now, 0.08);
      this.b737BypassNoiseGain?.gain.setTargetAtTime(0.05 + powerSq * powerSq * 0.24 + revBoost * 0.32, now, 0.08);

      // Layer E: Boeing 737 Flight-Deck Avionics Cooling Fans & Packs (cockpit mode only)
      this.b737PacksGain?.gain.setTargetAtTime(isCockpit ? 0.055 : 0, now, 0.12);
      this.b737BusGain?.gain.setTargetAtTime(isCockpit ? 0.007 : 0, now, 0.12);
    } else if (this.aircraftType === 'f16') {
      // Silence Prop and 737 engines
      this.engineGain?.gain.setTargetAtTime(0, now, 0.06);
      this.propModGain?.gain.setTargetAtTime(0, now, 0.06);
      this.b737MasterGain?.gain.setTargetAtTime(0, now, 0.08);
      this.b737PacksGain?.gain.setTargetAtTime(0, now, 0.08);
      this.b737BusGain?.gain.setTargetAtTime(0, now, 0.08);

      const abBoost = Math.max(0, (engineRpm - 0.78) / 0.22);
      const n1Freq = 340 + engineRpm * 780 + Math.min(airspeedKnots, 380) * 0.22;
      this.f16TurbineOsc1?.frequency.setTargetAtTime(n1Freq, now, 0.06);
      this.f16TurbineOsc2?.frequency.setTargetAtTime(n1Freq * 2.018, now, 0.06);
      this.f16TurbineFilter?.frequency.setTargetAtTime(n1Freq * 1.55, now, 0.06);
      this.f16TurbineGain?.gain.setTargetAtTime(0.045 + engineRpm * 0.095, now, 0.06);

      this.f16NoiseFilter?.frequency.setTargetAtTime(220 + engineRpm * 720 + abBoost * 520, now, 0.06);
      this.f16NoiseGain?.gain.setTargetAtTime(0.16 + engineRpm * engineRpm * 0.34 + abBoost * 0.18, now, 0.06);
    } else {
      // Silence Jet paths; drive SkyTourer Prop drone
      this.f16NoiseGain?.gain.setTargetAtTime(0, now, 0.06);
      this.f16TurbineGain?.gain.setTargetAtTime(0, now, 0.06);
      this.b737MasterGain?.gain.setTargetAtTime(0, now, 0.08);
      this.b737PacksGain?.gain.setTargetAtTime(0, now, 0.08);
      this.b737BusGain?.gain.setTargetAtTime(0, now, 0.08);

      const baseFreq = 42 + engineRpm * 82 + Math.min(airspeedKnots, 140) * 0.08;
      this.engineOsc1?.frequency.setTargetAtTime(baseFreq, now, 0.05);
      this.engineOsc2?.frequency.setTargetAtTime(baseFreq * 1.995, now, 0.05);
      this.propLfo?.frequency.setTargetAtTime(16 + engineRpm * 42, now, 0.05);
      this.propModGain?.gain.setTargetAtTime(0.05 + engineRpm * 0.08, now, 0.05);
      this.engineFilter?.frequency.setTargetAtTime(150 + engineRpm * 520, now, 0.06);
      this.engineGain?.gain.setTargetAtTime(0.16 + engineRpm * 0.22, now, 0.06);
    }

    // Aerodynamic Wind Rush (higher pitch airframe slipstream inside pressurized 737 windshield)
    const windDiv = this.aircraftType === 'f16' ? 290 : this.aircraftType === 'jet737' ? 195 : 115;
    const speedNorm = Math.max(0, Math.min(1, (airspeedKnots - 25) / windDiv));
    const windMult = this.aircraftType === 'jet737' ? (isCockpit ? 0.36 : 0.24) : 0.32;
    const windVol = speedNorm * speedNorm * windMult;
    const windFreq = this.aircraftType === 'jet737' && isCockpit ? 520 + speedNorm * 1250 : 320 + speedNorm * 980;
    this.windGain?.gain.setTargetAtTime(windVol, now, 0.08);
    this.windFilter?.frequency.setTargetAtTime(windFreq, now, 0.08);

    // Runway Tarmac Tire Rolling Rumble + Subtle Expansion-Joint Pulse on Ground Roll
    if (onGround && airspeedKnots > 4) {
      const rollNorm = Math.min(1, (airspeedKnots - 4) / (this.aircraftType === 'jet737' ? 105 : 65));
      this.rollJointPhase += dt * (2.5 + rollNorm * 7.5);
      const jointBump = 0.85 + Math.pow(Math.max(0, Math.sin(this.rollJointPhase * Math.PI * 2)), 8) * 0.35;
      const rollScale = this.aircraftType === 'jet737' ? 0.32 : 0.16;
      this.rollFilter?.frequency.setTargetAtTime(75 + rollNorm * 125, now, 0.05);
      this.rollGain?.gain.setTargetAtTime(rollNorm * rollScale * jointBump, now, 0.05);
    } else {
      this.rollGain?.gain.setTargetAtTime(0, now, 0.05);
    }

    // Stall Warning: Authentic Boeing 737 Mechanical Stick Shaker vs Standard Horn
    if (isStalling) {
      if (this.aircraftType === 'jet737') {
        this.stallGain?.gain.setTargetAtTime(0, now, 0.02);
        this.shakerPhase += dt * 16.5; // Iconic ~16.5 Hz Boeing control-column stick shaker rattle
        const clack = (this.shakerPhase % 1) < 0.45 ? 1 : 0.12;
        this.b737ShakerGain?.gain.setTargetAtTime(0.32 * clack, now, 0.006);
      } else {
        this.b737ShakerGain?.gain.setTargetAtTime(0, now, 0.02);
        this.stallPhase += dt * 4.2;
        const pulseOn = (this.stallPhase % 1) < 0.52;
        this.stallGain?.gain.setTargetAtTime(pulseOn ? 0.16 : 0, now, 0.015);
      }
    } else {
      this.stallPhase = 0;
      this.shakerPhase = 0;
      this.stallGain?.gain.setTargetAtTime(0, now, 0.02);
      this.b737ShakerGain?.gain.setTargetAtTime(0, now, 0.02);
    }
  }

  public playRingChime(): void {
    if (!this.ctx || !this.masterGain || this.muted || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;

    if (this.aircraftType === 'jet737') {
      // Classic Boeing 737 Flight-Deck Altitude Alert C-Chord chime (C5 + E5 + G5)
      const chord = [523.25, 659.25, 783.99];
      chord.forEach((freq) => {
        if (!this.ctx || !this.masterGain) return;
        const osc = this.ctx.createOscillator();
        const gain = this.ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(freq, now);

        gain.gain.setValueAtTime(0.001, now);
        gain.gain.linearRampToValueAtTime(0.11, now + 0.02);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.65);

        osc.connect(gain);
        gain.connect(this.masterGain);
        osc.start(now);
        osc.stop(now + 0.68);
      });
      return;
    }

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

  public playFlapActuation(deploying: boolean): void {
    if (!this.ctx || !this.masterGain || this.muted || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;

    if (this.aircraftType !== 'jet737') {
      this.playClick();
      return;
    }

    // Authentic Boeing 737 Flap Drive Hydraulic/Electric Jackscrew Whirr + Detent Lever Click
    const clickOsc = this.ctx.createOscillator();
    const clickGain = this.ctx.createGain();
    clickOsc.type = 'triangle';
    clickOsc.frequency.setValueAtTime(820, now);
    clickOsc.frequency.exponentialRampToValueAtTime(280, now + 0.03);
    clickGain.gain.setValueAtTime(0.14, now);
    clickGain.gain.exponentialRampToValueAtTime(0.001, now + 0.035);
    clickOsc.connect(clickGain);
    clickGain.connect(this.masterGain);
    clickOsc.start(now);
    clickOsc.stop(now + 0.04);

    const motor = this.ctx.createOscillator();
    const motor2 = this.ctx.createOscillator();
    const filter = this.ctx.createBiquadFilter();
    const gain = this.ctx.createGain();

    motor.type = 'sawtooth';
    motor2.type = 'triangle';
    const startHz = deploying ? 310 : 390;
    const endHz = deploying ? 265 : 440;
    motor.frequency.setValueAtTime(startHz, now + 0.05);
    motor.frequency.linearRampToValueAtTime(endHz, now + 1.05);
    motor2.frequency.setValueAtTime(startHz * 2.02, now + 0.05);
    motor2.frequency.linearRampToValueAtTime(endHz * 2.02, now + 1.05);

    filter.type = 'bandpass';
    filter.frequency.value = 640;
    filter.Q.value = 2.8;

    gain.gain.setValueAtTime(0.001, now + 0.04);
    gain.gain.linearRampToValueAtTime(0.085, now + 0.14);
    gain.gain.setValueAtTime(0.085, now + 0.94);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 1.12);

    motor.connect(filter);
    motor2.connect(filter);
    filter.connect(gain);
    gain.connect(this.masterGain);
    motor.start(now + 0.04);
    motor2.start(now + 0.04);
    motor.stop(now + 1.15);
    motor2.stop(now + 1.15);
  }

  public playTouchdownThump(impactSpeedMs: number): void {
    if (!this.ctx || !this.masterGain || this.muted || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    const intensity = Math.min(1, Math.max(0.18, impactSpeedMs / 10));

    // Heavy oleo-strut main landing gear compression thud
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(this.aircraftType === 'jet737' ? 88 : 115, now);
    osc.frequency.exponentialRampToValueAtTime(this.aircraftType === 'jet737' ? 24 : 34, now + 0.22);

    gain.gain.setValueAtTime((this.aircraftType === 'jet737' ? 0.52 : 0.32) * intensity, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.26);

    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.28);

    // Authentic Boeing 737 main-bogie rubber tire chirp on tarmac + cabin rattle burst
    if (this.aircraftType === 'jet737') {
      const chirp = this.ctx.createOscillator();
      const chirpFilter = this.ctx.createBiquadFilter();
      const chirpGain = this.ctx.createGain();
      chirp.type = 'sawtooth';
      chirp.frequency.setValueAtTime(1480 + Math.random() * 180, now);
      chirp.frequency.exponentialRampToValueAtTime(920, now + 0.14);

      chirpFilter.type = 'bandpass';
      chirpFilter.frequency.value = 1350;
      chirpFilter.Q.value = 4.5;

      chirpGain.gain.setValueAtTime(0.001, now);
      chirpGain.gain.linearRampToValueAtTime(0.14 * intensity, now + 0.015);
      chirpGain.gain.exponentialRampToValueAtTime(0.001, now + 0.16);

      chirp.connect(chirpFilter);
      chirpFilter.connect(chirpGain);
      chirpGain.connect(this.masterGain);
      chirp.start(now);
      chirp.stop(now + 0.18);

      if (this.noiseBuffer) {
        const rattle = this.ctx.createBufferSource();
        rattle.buffer = this.noiseBuffer;
        const rf = this.ctx.createBiquadFilter();
        rf.type = 'lowpass';
        rf.frequency.value = 260;
        const rg = this.ctx.createGain();
        rg.gain.setValueAtTime(0.32 * intensity, now);
        rg.gain.exponentialRampToValueAtTime(0.001, now + 0.34);
        rattle.connect(rf);
        rf.connect(rg);
        rg.connect(this.masterGain);
        rattle.start(now);
        rattle.stop(now + 0.36);
      }
    }
  }

  public playCrashImpact(isWater: boolean, intensity = 1): void {
    if (!this.ctx || !this.masterGain || this.muted || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    const amp = Math.min(1.2, Math.max(0.3, intensity));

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

    const is737 = this.aircraftType === 'jet737';
    const dur = is737 ? 1.15 : 0.72;

    // Hydraulic pump motor + airflow rush through open wheel well
    const whirr = this.ctx.createOscillator();
    const whirrFilter = this.ctx.createBiquadFilter();
    const whirrGain = this.ctx.createGain();
    whirr.type = 'sawtooth';
    whirr.frequency.setValueAtTime(deploying ? (is737 ? 128 : 155) : is737 ? 182 : 210, now);
    whirr.frequency.linearRampToValueAtTime(deploying ? (is737 ? 96 : 115) : is737 ? 225 : 255, now + dur);
    whirrFilter.type = 'bandpass';
    whirrFilter.frequency.value = is737 ? 280 : 340;
    whirrFilter.Q.value = 2.0;

    whirrGain.gain.setValueAtTime(0.001, now);
    whirrGain.gain.linearRampToValueAtTime(is737 ? 0.14 : 0.11, now + 0.08);
    whirrGain.gain.setValueAtTime(is737 ? 0.14 : 0.11, now + dur - 0.1);
    whirrGain.gain.exponentialRampToValueAtTime(0.001, now + dur + 0.08);

    whirr.connect(whirrFilter);
    whirrFilter.connect(whirrGain);
    whirrGain.connect(this.masterGain);
    whirr.start(now);
    whirr.stop(now + dur + 0.1);

    if (is737 && this.noiseBuffer) {
      // Wheel-well aerodynamic cavity roar while gear doors are in transit
      const wellNoise = this.ctx.createBufferSource();
      wellNoise.buffer = this.noiseBuffer;
      const wf = this.ctx.createBiquadFilter();
      wf.type = 'lowpass';
      wf.frequency.value = 340;
      const wg = this.ctx.createGain();
      wg.gain.setValueAtTime(0.001, now);
      wg.gain.linearRampToValueAtTime(0.22, now + 0.15);
      wg.gain.setValueAtTime(0.22, now + dur - 0.15);
      wg.gain.exponentialRampToValueAtTime(0.001, now + dur + 0.05);
      wellNoise.connect(wf);
      wf.connect(wg);
      wg.connect(this.masterGain);
      wellNoise.start(now);
      wellNoise.stop(now + dur + 0.08);
    }

    // Heavy mechanical uplock / downlock clunk at end of stroke
    const clunk = this.ctx.createOscillator();
    const clunkGain = this.ctx.createGain();
    clunk.type = 'triangle';
    clunk.frequency.setValueAtTime(deploying ? (is737 ? 76 : 98) : is737 ? 98 : 122, now + dur - 0.02);
    clunk.frequency.exponentialRampToValueAtTime(is737 ? 26 : 38, now + dur + 0.16);
    clunkGain.gain.setValueAtTime(0.001, now + dur - 0.03);
    clunkGain.gain.linearRampToValueAtTime(is737 ? 0.36 : 0.24, now + dur - 0.01);
    clunkGain.gain.exponentialRampToValueAtTime(0.001, now + dur + 0.18);

    clunk.connect(clunkGain);
    clunkGain.connect(this.masterGain);
    clunk.start(now + dur - 0.03);
    clunk.stop(now + dur + 0.2);
  }

  public playRocketLaunch(): void {
    if (!this.ctx || !this.masterGain || this.muted || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;

    // 1. Metallic LAU-129 missile rail detent release clack (0..35ms)
    const clack = this.ctx.createOscillator();
    const clackGain = this.ctx.createGain();
    clack.type = 'square';
    clack.frequency.setValueAtTime(1420, now);
    clack.frequency.exponentialRampToValueAtTime(340, now + 0.032);
    clackGain.gain.setValueAtTime(0.18, now);
    clackGain.gain.exponentialRampToValueAtTime(0.001, now + 0.038);
    clack.connect(clackGain);
    clackGain.connect(this.masterGain);
    clack.start(now);
    clack.stop(now + 0.042);

    // 2. Solid-propellant rocket motor ignition "THOOM" chest kick (15..220ms)
    const ign = this.ctx.createOscillator();
    const ignFilter = this.ctx.createBiquadFilter();
    const ignGain = this.ctx.createGain();
    ign.type = 'sawtooth';
    ign.frequency.setValueAtTime(165, now + 0.015);
    ign.frequency.exponentialRampToValueAtTime(34, now + 0.24);
    ignFilter.type = 'lowpass';
    ignFilter.frequency.setValueAtTime(380, now + 0.015);
    ignGain.gain.setValueAtTime(0.001, now + 0.01);
    ignGain.gain.linearRampToValueAtTime(0.46, now + 0.032);
    ignGain.gain.exponentialRampToValueAtTime(0.001, now + 0.26);
    ign.connect(ignFilter);
    ignFilter.connect(ignGain);
    ignGain.connect(this.masterGain);
    ign.start(now + 0.01);
    ign.stop(now + 0.28);

    // 3. High-energy solid rocket exhaust plume + realistic Doppler pitch drop & overdrive crackle
    if (this.noiseBuffer) {
      const shaper = this.ctx.createWaveShaper();
      shaper.curve = makeSoftClipCurve(2.2);

      // Upper scorching rocket hiss sweeping down as missile accelerates ahead
      const hiss = this.ctx.createBufferSource();
      hiss.buffer = this.noiseBuffer;
      const hissFilter = this.ctx.createBiquadFilter();
      hissFilter.type = 'bandpass';
      hissFilter.frequency.setValueAtTime(2150, now + 0.02);
      hissFilter.frequency.exponentialRampToValueAtTime(420, now + 0.96);
      hissFilter.Q.value = 0.72;

      const hissGain = this.ctx.createGain();
      hissGain.gain.setValueAtTime(0.005, now + 0.015);
      hissGain.gain.linearRampToValueAtTime(0.56, now + 0.055);
      hissGain.gain.setValueAtTime(0.44, now + 0.24);
      hissGain.gain.exponentialRampToValueAtTime(0.001, now + 1.02);

      hiss.connect(shaper);
      shaper.connect(hissFilter);
      hissFilter.connect(hissGain);
      hissGain.connect(this.masterGain);
      hiss.start(now + 0.015);
      hiss.stop(now + 1.06);

      // Deep sub-roar thrust tail
      const roar = this.ctx.createBufferSource();
      roar.buffer = this.noiseBuffer;
      const roarFilter = this.ctx.createBiquadFilter();
      roarFilter.type = 'lowpass';
      roarFilter.frequency.setValueAtTime(440, now + 0.02);
      roarFilter.frequency.exponentialRampToValueAtTime(140, now + 0.85);
      const roarGain = this.ctx.createGain();
      roarGain.gain.setValueAtTime(0.01, now + 0.015);
      roarGain.gain.linearRampToValueAtTime(0.42, now + 0.06);
      roarGain.gain.exponentialRampToValueAtTime(0.001, now + 0.88);

      roar.connect(roarFilter);
      roarFilter.connect(roarGain);
      roarGain.connect(this.masterGain);
      roar.start(now + 0.015);
      roar.stop(now + 0.92);
    }
  }

  public playCannonShot(): void {
    if (!this.ctx || !this.masterGain || this.muted || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;

    // Authentic F-16 M61A1 20mm Vulcan 6-Barrel Rotary Cannon ("BRRRRRRT" ~100 Hz firing harmonic!)
    // 1. Iconic brassy 100 Hz gatling buzz harmonic (overdriven dual sawtooth+square)
    const buzzShaper = this.ctx.createWaveShaper();
    buzzShaper.curve = makeSoftClipCurve(3.4);

    const buzzOsc1 = this.ctx.createOscillator();
    const buzzOsc2 = this.ctx.createOscillator();
    const buzzFilter = this.ctx.createBiquadFilter();
    const buzzGain = this.ctx.createGain();

    const baseHz = 96 + Math.random() * 10; // ~6,000 RPM rotary fundamental
    buzzOsc1.type = 'sawtooth';
    buzzOsc1.frequency.setValueAtTime(baseHz, now);
    buzzOsc1.frequency.exponentialRampToValueAtTime(baseHz * 0.72, now + 0.072);

    buzzOsc2.type = 'square';
    buzzOsc2.frequency.setValueAtTime(baseHz * 2.01, now);
    buzzOsc2.frequency.exponentialRampToValueAtTime(baseHz * 1.45, now + 0.068);

    buzzFilter.type = 'bandpass';
    buzzFilter.frequency.setValueAtTime(420 + Math.random() * 90, now);
    buzzFilter.Q.value = 1.4;

    buzzGain.gain.setValueAtTime(0.01, now);
    buzzGain.gain.linearRampToValueAtTime(0.38, now + 0.004);
    buzzGain.gain.exponentialRampToValueAtTime(0.001, now + 0.078);

    buzzOsc1.connect(buzzShaper);
    buzzOsc2.connect(buzzShaper);
    buzzShaper.connect(buzzFilter);
    buzzFilter.connect(buzzGain);
    buzzGain.connect(this.masterGain);

    buzzOsc1.start(now);
    buzzOsc2.start(now);
    buzzOsc1.stop(now + 0.082);
    buzzOsc2.stop(now + 0.082);

    // 2. Heavy airframe breech thump (felt through F-16 fuselage structure)
    const breech = this.ctx.createOscillator();
    const breechGain = this.ctx.createGain();
    breech.type = 'triangle';
    breech.frequency.setValueAtTime(125 + Math.random() * 16, now);
    breech.frequency.exponentialRampToValueAtTime(36, now + 0.055);
    breechGain.gain.setValueAtTime(0.34, now);
    breechGain.gain.exponentialRampToValueAtTime(0.001, now + 0.06);
    breech.connect(breechGain);
    breechGain.connect(this.masterGain);
    breech.start(now);
    breech.stop(now + 0.064);

    // 3. Sharp supersonic 20mm muzzle blast crack + mechanical rotary bolt clatter
    if (this.noiseBuffer) {
      const crack = this.ctx.createBufferSource();
      crack.buffer = this.noiseBuffer;
      const crackFilter = this.ctx.createBiquadFilter();
      crackFilter.type = 'bandpass';
      crackFilter.frequency.setValueAtTime(2200 + Math.random() * 550, now);
      crackFilter.Q.value = 1.1;

      const crackGain = this.ctx.createGain();
      crackGain.gain.setValueAtTime(0.34, now);
      crackGain.gain.exponentialRampToValueAtTime(0.001, now + 0.036);

      crack.connect(crackFilter);
      crackFilter.connect(crackGain);
      crackGain.connect(this.masterGain);
      crack.start(now);
      crack.stop(now + 0.042);
    }
  }

  public playExplosion(isWater: boolean, intensity = 1): void {
    if (!this.ctx || !this.masterGain || this.muted || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    const amp = Math.min(1.25, Math.max(0.14, intensity));

    // 1. Instant shockwave pressure transient + deep chest-rattling sub-bass boom
    const boom = this.ctx.createOscillator();
    const boomFilter = this.ctx.createBiquadFilter();
    const boomGain = this.ctx.createGain();
    boom.type = isWater ? 'sine' : 'sawtooth';
    boom.frequency.setValueAtTime(isWater ? 88 : 135, now);
    boom.frequency.exponentialRampToValueAtTime(isWater ? 22 : 17, now + (isWater ? 0.55 : 0.88));
    boomFilter.type = 'lowpass';
    boomFilter.frequency.setValueAtTime(isWater ? 240 : 320, now);

    boomGain.gain.setValueAtTime(0.72 * amp, now);
    boomGain.gain.exponentialRampToValueAtTime(0.001, now + (isWater ? 0.65 : 1.02));

    boom.connect(boomFilter);
    boomFilter.connect(boomGain);
    boomGain.connect(this.masterGain);
    boom.start(now);
    boom.stop(now + 1.08);

    if (this.noiseBuffer) {
      // 2. Sharp supersonic detonation crack (initial 55ms shock front)
      if (!isWater) {
        const snap = this.ctx.createBufferSource();
        snap.buffer = this.noiseBuffer;
        const sf = this.ctx.createBiquadFilter();
        sf.type = 'highpass';
        sf.frequency.value = 950;
        const sg = this.ctx.createGain();
        sg.gain.setValueAtTime(0.62 * amp, now);
        sg.gain.exponentialRampToValueAtTime(0.001, now + 0.065);
        snap.connect(sf);
        sf.connect(sg);
        sg.connect(this.masterGain);
        snap.start(now);
        snap.stop(now + 0.075);
      }

      // 3. Overdriven fireball roar / water geyser cascade
      const shaper = this.ctx.createWaveShaper();
      shaper.curve = makeSoftClipCurve(isWater ? 1.2 : 2.8);

      const noise = this.ctx.createBufferSource();
      noise.buffer = this.noiseBuffer;
      const filter = this.ctx.createBiquadFilter();
      filter.type = isWater ? 'bandpass' : 'lowpass';
      filter.frequency.setValueAtTime(isWater ? 1250 : 1950, now);
      filter.frequency.exponentialRampToValueAtTime(isWater ? 280 : 120, now + 1.18);
      filter.Q.value = isWater ? 0.78 : 1.15;

      const nGain = this.ctx.createGain();
      nGain.gain.setValueAtTime(0.76 * amp, now);
      nGain.gain.exponentialRampToValueAtTime(0.001, now + 1.24);

      noise.connect(shaper);
      shaper.connect(filter);
      filter.connect(nGain);
      nGain.connect(this.masterGain);
      noise.start(now);
      noise.stop(now + 1.3);
    }
  }

  public playReload(): void {
    if (!this.ctx || !this.masterGain || this.muted || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;

    // 1. Mechanical Vulcan ammo drum ratchet bursts
    for (let i = 0; i < 4; i++) {
      const t = now + i * 0.048;
      const tick = this.ctx.createOscillator();
      const tg = this.ctx.createGain();
      tick.type = 'sawtooth';
      tick.frequency.setValueAtTime(520 + i * 75, t);
      tick.frequency.exponentialRampToValueAtTime(240, t + 0.032);
      tg.gain.setValueAtTime(0.14, t);
      tg.gain.exponentialRampToValueAtTime(0.001, t + 0.038);
      tick.connect(tg);
      tg.connect(this.masterGain);
      tick.start(t);
      tick.stop(t + 0.042);
    }

    // 2. Heavy hydraulic ordnance pylon lock-clunk + armed confirmation chime
    const lock = this.ctx.createOscillator();
    const lg = this.ctx.createGain();
    lock.type = 'triangle';
    lock.frequency.setValueAtTime(140, now + 0.21);
    lock.frequency.exponentialRampToValueAtTime(42, now + 0.34);
    lg.gain.setValueAtTime(0.28, now + 0.21);
    lg.gain.exponentialRampToValueAtTime(0.001, now + 0.36);
    lock.connect(lg);
    lg.connect(this.masterGain);
    lock.start(now + 0.21);
    lock.stop(now + 0.38);
  }

  public playAtcRadioBeep(): void {
    if (!this.ctx || !this.masterGain || this.muted || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;

    // Brief VHF bandpass radio squelch tail + crisp Roger tone
    if (this.noiseBuffer) {
      const sq = this.ctx.createBufferSource();
      sq.buffer = this.noiseBuffer;
      const bp = this.ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = 1850;
      bp.Q.value = 2.6;
      const sg = this.ctx.createGain();
      sg.gain.setValueAtTime(0.18, now);
      sg.gain.exponentialRampToValueAtTime(0.001, now + 0.085);
      sq.connect(bp);
      bp.connect(sg);
      sg.connect(this.masterGain);
      sq.start(now, Math.random() * 1.5);
      sq.stop(now + 0.095);
    }

    const osc = this.ctx.createOscillator();
    const og = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(1180, now + 0.02);
    osc.frequency.setValueAtTime(1420, now + 0.065);
    og.gain.setValueAtTime(0.09, now + 0.02);
    og.gain.exponentialRampToValueAtTime(0.001, now + 0.13);
    osc.connect(og);
    og.connect(this.masterGain);
    osc.start(now + 0.02);
    osc.stop(now + 0.14);
  }

  public playAutopilotTone(engaged: boolean): void {
    if (!this.ctx || !this.masterGain || this.muted || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;

    if (engaged) {
      // Clean two-note avionics engage chime
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(660, now);
      osc.frequency.setValueAtTime(990, now + 0.065);
      g.gain.setValueAtTime(0.11, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.22);
      osc.connect(g);
      g.connect(this.masterGain);
      osc.start(now);
      osc.stop(now + 0.24);
    } else {
      // Authentic Boeing-style descending cavalry disconnect warble
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'sawtooth';
      const lp = this.ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 1800;
      osc.frequency.setValueAtTime(920, now);
      osc.frequency.setValueAtTime(680, now + 0.08);
      osc.frequency.setValueAtTime(920, now + 0.16);
      osc.frequency.setValueAtTime(680, now + 0.24);
      g.gain.setValueAtTime(0.11, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.36);
      osc.connect(lp);
      lp.connect(g);
      g.connect(this.masterGain);
      osc.start(now);
      osc.stop(now + 0.38);
    }
  }

  public playThunder(intensity = 0.85): void {
    if (!this.ctx || !this.masterGain || this.muted || this.ctx.state !== 'running' || !this.noiseBuffer) return;
    const now = this.ctx.currentTime + 0.18 + Math.random() * 0.35;
    const amp = Math.max(0.25, Math.min(1.0, intensity));

    // Rolling alpine thunderstorm clap & echoing valley sub-bass rumble
    const rumble = this.ctx.createBufferSource();
    rumble.buffer = this.noiseBuffer;
    rumble.loop = true;

    const lp = this.ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(340, now);
    lp.frequency.exponentialRampToValueAtTime(68, now + 2.6);
    lp.Q.value = 1.2;

    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(0.55 * amp, now + 0.12);
    g.gain.linearRampToValueAtTime(0.28 * amp, now + 0.65);
    g.gain.linearRampToValueAtTime(0.38 * amp, now + 1.05);
    g.gain.exponentialRampToValueAtTime(0.001, now + 2.9);

    rumble.connect(lp);
    lp.connect(g);
    g.connect(this.masterGain);
    rumble.start(now, Math.random() * 1.5);
    rumble.stop(now + 3.0);
  }

  public dispose(): void {
    const stoppable = [
      this.engineOsc1,
      this.engineOsc2,
      this.propLfo,
      this.f16NoiseSource,
      this.f16TurbineOsc1,
      this.f16TurbineOsc2,
      this.b737BuzzOscL,
      this.b737BuzzOscR,
      this.b737FanOscL,
      this.b737FanOscR,
      this.b737FanHarmOsc,
      this.b737CoreOsc,
      this.b737SubNoiseSrc,
      this.b737BypassNoiseSrc,
      this.b737PacksNoiseSrc,
      this.b737BusOsc,
      this.b737ShakerOsc,
      this.b737ShakerNoiseSrc,
      this.windSource,
      this.rollSource,
      this.rainSource,
      this.stallOsc,
    ];
    for (const node of stoppable) {
      try {
        node?.stop();
      } catch {
        // Ignore already stopped nodes
      }
    }
    this.compressor?.disconnect();
    if (this.ctx) {
      void this.ctx.close();
      this.ctx = null;
    }
    this.initialized = false;
  }
}
