import * as THREE from 'three';
import { AIRCRAFT_SPECS } from './aircraft';
import { RUNWAY_END_PRESETS } from './terrain';
import type {
  AtcCommandId,
  AtcMessage,
  AtcSnapshot,
  FlightPhysicsState,
  RunwayEndId,
  TimeOfDay,
} from './types';

// Working Aviation ATC Radio & Voice Controller
// Supports Alpine Valley Tower (118.40 MHz) & Mountain Outpost Approach (124.75 MHz)
// Generates live ICAO-style clearances, magnetic vectors, DME distances, QNH/wind,
// ILS frequency tuning, and optional Web Speech API VHF voice synthesis.

const M_TO_NM = 0.000539957;

const ILS_FREQUENCIES: Record<RunwayEndId, string> = {
  rwy36: '110.90 MHz',
  rwy18: '109.50 MHz',
  rwy09: '111.30 MHz',
  rwy27: '111.70 MHz',
};

function formatHdg3(deg: number): string {
  let n = Math.round(deg) % 360;
  if (n <= 0) n += 360;
  return String(n).padStart(3, '0');
}

function getCallsign(state: FlightPhysicsState): string {
  if (state.aircraftType === 'jet737') return 'AeroJet 737';
  if (state.aircraftType === 'f16') return 'Viper One';
  return 'SkyTourer November-42';
}

function getTimestamp(): string {
  const d = new Date();
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}:${String(d.getSeconds()).padStart(2, '0')}`;
}

export interface AtcCommandResult {
  clearedRunway?: RunwayEndId;
  eventMessage: string;
}

export class AtcRadioController {
  private messages: AtcMessage[] = [];
  private nextId = 1;
  private activeFrequency = '118.40 TWR';
  private clearanceStatus = 'Standing by on Valley Tower 118.40';
  private clearedRunway: RunwayEndId | null = null;
  private clearedForTakeoff = false;
  private clearedToLand = false;
  private announcedTouchdown = false;
  private announcedShortFinal = false;
  private voiceEnabled = true;

  constructor() {
    this.pushMessage(
      'ATC',
      'Alpine Valley Tower, frequency 118.40. Wind 270 at 6 knots, QNH 1013. Report ready for departure or approach.',
    );
  }

  public setVoiceEnabled(enabled: boolean): void {
    this.voiceEnabled = enabled;
    if (!enabled && typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try {
        window.speechSynthesis.cancel();
      } catch {
        // Ignore browser speech errors
      }
    }
  }

  public reset(): void {
    this.clearedForTakeoff = false;
    this.clearedToLand = false;
    this.announcedTouchdown = false;
    this.announcedShortFinal = false;
    this.clearedRunway = null;
    this.clearanceStatus = 'Standing by on Valley Tower 118.40';
    this.activeFrequency = '118.40 TWR';
  }

  public getSnapshot(): AtcSnapshot {
    return {
      activeFrequency: this.activeFrequency,
      clearanceStatus: this.clearanceStatus,
      clearedRunway: this.clearedRunway,
      messages: this.messages.slice(-6),
    };
  }

  private pushMessage(sender: 'PILOT' | 'ATC', text: string, speak = false, muted = false): void {
    this.messages.push({
      id: this.nextId++,
      sender,
      text,
      time: getTimestamp(),
    });
    if (this.messages.length > 16) {
      this.messages.shift();
    }

    if (speak && this.voiceEnabled && !muted && typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try {
        window.speechSynthesis.cancel();
        const utter = new SpeechSynthesisUtterance(text);
        utter.lang = 'en-US';
        utter.rate = 1.08;
        utter.pitch = 0.94;
        utter.volume = 0.72;
        window.speechSynthesis.speak(utter);
      } catch {
        // Speech synthesis unavailable in sandboxed iframe — transcript still shown cleanly
      }
    }
  }

  private computeNearestRunway(pos: THREE.Vector3): RunwayEndId {
    const ids: RunwayEndId[] = ['rwy36', 'rwy18', 'rwy09', 'rwy27'];
    let best: RunwayEndId = 'rwy36';
    let bestD = Infinity;
    for (const id of ids) {
      const p = RUNWAY_END_PRESETS[id];
      const d = Math.hypot(pos.x - p.thresholdX, pos.z - p.thresholdZ);
      if (d < bestD) {
        bestD = d;
        best = id;
      }
    }
    return best;
  }

  private computeVectorToRunway(pos: THREE.Vector3, runwayId: RunwayEndId): {
    bearingDeg: number;
    distanceNm: number;
    iafBearingDeg: number;
  } {
    const p = RUNWAY_END_PRESETS[runwayId];
    const dx = p.thresholdX - pos.x;
    const dz = p.thresholdZ - pos.z;
    let bearingDeg = THREE.MathUtils.radToDeg(Math.atan2(dx, -dz));
    if (bearingDeg <= 0) bearingDeg += 360;
    const distanceNm = Math.hypot(dx, dz) * M_TO_NM;

    // Initial Approach Fix 1400m ahead of threshold along inbound course
    const iafX = p.thresholdX - p.dirX * 1400;
    const iafZ = p.thresholdZ - p.dirZ * 1400;
    let iafBearingDeg = THREE.MathUtils.radToDeg(Math.atan2(iafX - pos.x, -(iafZ - pos.z)));
    if (iafBearingDeg <= 0) iafBearingDeg += 360;

    return { bearingDeg, distanceNm, iafBearingDeg };
  }

  public executeCommand(
    cmd: AtcCommandId,
    state: FlightPhysicsState,
    selectedRunway: RunwayEndId,
    timeOfDay: TimeOfDay,
    muted: boolean,
    rainIntensity = 0,
    cloudCoverage = 0.48,
  ): AtcCommandResult {
    const callsign = getCallsign(state);
    const preset = RUNWAY_END_PRESETS[selectedRunway];
    const isMountain = selectedRunway === 'rwy09' || selectedRunway === 'rwy27';
    this.activeFrequency = isMountain ? '124.75 OUTPOST' : '118.40 TWR';
    const station = isMountain ? 'Mountain Outpost Tower' : 'Alpine Valley Tower';

    if (cmd === 'takeoff') {
      const rwyId = this.computeNearestRunway(state.position);
      const rwy = RUNWAY_END_PRESETS[rwyId];
      this.pushMessage('PILOT', `${station}, ${callsign}, ready for departure ${rwy.label}.`);
      if (!state.onGround) {
        const reply = `${callsign}, radar shows you already airborne at ${Math.round(state.altitudeFt)} feet. Maintain runway heading, squawk VFR.`;
        this.pushMessage('ATC', reply, true, muted);
        return { eventMessage: `ATC: ${callsign}, already airborne — maintain current climb` };
      }
      this.clearedForTakeoff = true;
      this.clearedToLand = false;
      this.clearedRunway = rwyId;
      this.announcedTouchdown = false;
      this.clearanceStatus = `Cleared Takeoff ${rwy.label} · Climb 2,500 ft`;
      const reply = `${callsign}, wind 270 at 6 knots, QNH 1013. Cleared for takeoff ${rwy.label}, climb runway heading ${formatHdg3(rwy.headingDeg)} to 2,500 feet.`;
      this.pushMessage('ATC', reply, true, muted);
      return {
        clearedRunway: rwyId,
        eventMessage: `ATC: Cleared for takeoff ${rwy.label} · Wind 270/6 kt · Climb 2,500 ft`,
      };
    }

    if (cmd === 'ils_approach') {
      const vec = this.computeVectorToRunway(state.position, selectedRunway);
      const freq = ILS_FREQUENCIES[selectedRunway];
      this.pushMessage(
        'PILOT',
        `${station}, ${callsign}, ${vec.distanceNm.toFixed(1)} miles out, requesting ILS approach ${preset.label}.`,
      );
      this.clearedToLand = true;
      this.clearedRunway = selectedRunway;
      this.announcedTouchdown = false;
      this.announcedShortFinal = false;
      this.clearanceStatus = `Cleared ILS ${preset.label} (${freq}) · CRS ${formatHdg3(preset.headingDeg)}°`;
      const recAltFt = Math.round((preset.surfaceY + 135) * 3.28084 / 100) * 100;
      const reply = `${callsign}, cleared ILS ${preset.label} approach, frequency ${freq}, final course ${formatHdg3(preset.headingDeg)}. Turn heading ${formatHdg3(vec.iafBearingDeg)}, descend to ${recAltFt} feet. PAPI lights active, cleared to land ${preset.label}.`;
      this.pushMessage('ATC', reply, true, muted);
      return {
        clearedRunway: selectedRunway,
        eventMessage: `ATC: Cleared ILS ${preset.label} (${freq}) · Fly HDG ${formatHdg3(vec.iafBearingDeg)}° · PAPI active`,
      };
    }

    if (cmd === 'vectors') {
      const vec = this.computeVectorToRunway(state.position, selectedRunway);
      this.pushMessage('PILOT', `${station}, ${callsign}, request radar vectors to ${preset.airport} ${preset.label}.`);
      const reply = `${callsign}, radar contact at ${Math.round(state.altitudeFt)} feet. Fly heading ${formatHdg3(vec.bearingDeg)} for ${preset.label}, distance ${vec.distanceNm.toFixed(1)} nautical miles. Field elevation ${Math.round(preset.surfaceY * 3.28084)} feet.`;
      this.pushMessage('ATC', reply, true, muted);
      this.clearanceStatus = `Vectors ${preset.label}: HDG ${formatHdg3(vec.bearingDeg)}° · ${vec.distanceNm.toFixed(1)} NM`;
      return {
        eventMessage: `ATC Vectors: Fly HDG ${formatHdg3(vec.bearingDeg)}° · ${vec.distanceNm.toFixed(1)} NM to ${preset.label}`,
      };
    }

    if (cmd === 'go_around') {
      this.pushMessage('PILOT', `${station}, ${callsign}, going around!`);
      this.clearedToLand = false;
      this.announcedShortFinal = false;
      this.clearanceStatus = `Missed Approach · Climb 2,500 ft HDG ${formatHdg3(preset.headingDeg)}°`;
      const reply = `${callsign}, roger go-around. Climb straight ahead heading ${formatHdg3(preset.headingDeg)} to 2,500 feet, report ready for vectors back to final.`;
      this.pushMessage('ATC', reply, true, muted);
      return {
        eventMessage: `ATC: Go-around acknowledged — climb 2,500 ft, HDG ${formatHdg3(preset.headingDeg)}°`,
      };
    }

    if (cmd === 'weather') {
      this.pushMessage('PILOT', `${station}, ${callsign}, request current weather and altimeter.`);
      const cloudText =
        cloudCoverage < 0.08
          ? 'sky clear'
          : cloudCoverage < 0.35
            ? 'few clouds at 5,500 feet'
            : cloudCoverage < 0.65
              ? 'scattered alpine cumulus at 4,500 feet'
              : cloudCoverage < 0.88
                ? 'broken cloud ceiling at 3,200 feet'
                : 'dense overcast ceiling at 2,400 feet';
      const rainText =
        rainIntensity < 0.05
          ? 'dry, visibility 10 miles'
          : rainIntensity < 0.32
            ? 'light drizzle, visibility 6 miles'
            : rainIntensity < 0.68
              ? 'moderate rain, wet runway, visibility 4 miles'
              : 'heavy rain and thunderstorm activity, gusts 24 knots, visibility 2 miles';
      const windKt = Math.round(6 + rainIntensity * 18);
      const qnh = Math.round(1013 - rainIntensity * 14);
      const timeNote = timeOfDay === 'night' ? 'Night operations, runway and PAPI lights high.' : 'Daylight operations.';
      const reply = `${callsign}, ${timeNote} ${cloudText}, ${rainText}. Wind 270 at ${windKt} knots, altimeter QNH ${qnh}. Active runways 36 and 09.`;
      this.pushMessage('ATC', reply, true, muted);
      return {
        eventMessage: `ATIS: ${cloudText} · ${rainText} · Wind 270/${windKt} kt · QNH ${qnh}`,
      };
    }

    // Emergency priority clearance
    const nearestId = this.computeNearestRunway(state.position);
    const nearest = RUNWAY_END_PRESETS[nearestId];
    const vec = this.computeVectorToRunway(state.position, nearestId);
    const spec = AIRCRAFT_SPECS[state.aircraftType];
    this.pushMessage('PILOT', `Mayday, Mayday, ${callsign} requesting priority emergency landing!`);
    this.clearedToLand = true;
    this.clearedRunway = nearestId;
    this.clearanceStatus = `PRIORITY LANDING ${nearest.label} · HDG ${formatHdg3(vec.bearingDeg)}°`;
    const reply = `${callsign}, roger emergency! All traffic holding. Direct ${nearest.label}, heading ${formatHdg3(vec.bearingDeg)}, ${vec.distanceNm.toFixed(1)} miles. Cleared to land any runway, fire crews standing by. Target approach ${Math.round(spec.approachSpeedMs * 1.943844)} knots.`;
    this.pushMessage('ATC', reply, true, muted);
    return {
      clearedRunway: nearestId,
      eventMessage: `ATC PRIORITY: Direct ${nearest.label} · HDG ${formatHdg3(vec.bearingDeg)}° (${vec.distanceNm.toFixed(1)} NM)`,
    };
  }

  // Passive automatic Tower callouts on short final & touchdown
  public checkAutoCallouts(state: FlightPhysicsState, muted: boolean): string | null {
    if (state.crashed) return null;
    const callsign = getCallsign(state);

    if (!state.onGround && this.clearedRunway && !this.announcedShortFinal) {
      const p = RUNWAY_END_PRESETS[this.clearedRunway];
      const dx = state.position.x - p.thresholdX;
      const dz = state.position.z - p.thresholdZ;
      const alongM = -(dx * p.dirX + dz * p.dirZ);
      const crossM = Math.abs(dx * p.dirZ - dz * p.dirX);
      if (alongM > 180 && alongM < 950 && crossM < 90 && state.aglFt < 420) {
        this.announcedShortFinal = true;
        const gearNote = AIRCRAFT_SPECS[state.aircraftType].hasRetractableGear && !state.gearDeployed
          ? ' CHECK GEAR DOWN!'
          : ' Gear appears down.';
        const reply = `${callsign}, short final ${p.label}, wind 270 at 6, cleared to land.${gearNote}`;
        this.pushMessage('ATC', reply, true, muted);
        return `ATC: Short final ${p.label}, cleared to land.${gearNote}`;
      }
    }

    if (state.onGround && state.onRunway && state.airspeedKnots < 35 && this.clearedToLand && !this.announcedTouchdown) {
      this.announcedTouchdown = true;
      this.clearedToLand = false;
      this.clearanceStatus = 'Landed — Vacate runway when able';
      const reply = `${callsign}, welcome to Alpine Valley. Vacate runway at next taxiway and contact Ground 121.7.`;
      this.pushMessage('ATC', reply, true, muted);
      return `ATC: Welcome to Alpine Valley — vacate runway when able`;
    }

    if (!state.onGround && this.clearedForTakeoff && state.aglFt > 320) {
      this.clearedForTakeoff = false;
      this.clearanceStatus = 'Airborne — Radar Contact';
    }

    return null;
  }

  public dispose(): void {
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try {
        window.speechSynthesis.cancel();
      } catch {
        // Ignore
      }
    }
  }
}
