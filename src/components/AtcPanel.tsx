import { Radio, X } from 'lucide-react';
import { useState } from 'react';
import { RUNWAY_END_PRESETS } from '../sim/terrain';
import type { AtcCommandId, AtcSnapshot, RunwayEndId } from '../sim/types';

interface AtcPanelProps {
  atc: AtcSnapshot;
  defaultRunway: RunwayEndId;
  onSendCommand: (cmd: AtcCommandId, runwayId: RunwayEndId) => void;
  onClose: () => void;
}

const RUNWAY_OPTIONS: RunwayEndId[] = ['rwy36', 'rwy18', 'rwy09', 'rwy27'];

export function AtcPanel({ atc, defaultRunway, onSendCommand, onClose }: AtcPanelProps) {
  const [selectedRunway, setSelectedRunway] = useState<RunwayEndId>(defaultRunway);

  const commands: Array<{ id: AtcCommandId; label: string; accent?: string }> = [
    { id: 'takeoff', label: 'Request Takeoff Clearance' },
    { id: 'ils_approach', label: `ILS Approach ${RUNWAY_END_PRESETS[selectedRunway].label}`, accent: 'text-fuchsia-200 border-fuchsia-400/40 bg-fuchsia-500/15 hover:bg-fuchsia-500/25' },
    { id: 'vectors', label: `Vectors to ${RUNWAY_END_PRESETS[selectedRunway].label}` },
    { id: 'go_around', label: 'Report Go-Around' },
    { id: 'weather', label: 'Weather & QNH (ATIS)' },
    { id: 'emergency', label: 'Mayday Priority Landing', accent: 'text-rose-200 border-rose-400/45 bg-rose-500/15 hover:bg-rose-500/28' },
  ];

  return (
    <div className="hud-panel pointer-events-auto w-[312px] rounded-xl p-3 text-slate-100 shadow-2xl">
      {/* Header */}
      <div className="flex items-center justify-between gap-2 pb-2 border-b border-white/10">
        <div className="flex items-center gap-1.5">
          <Radio className="w-3.5 h-3.5 text-sky-400" />
          <span className="font-display text-xs font-semibold tracking-wider uppercase text-slate-100">
            ATC Radio
          </span>
          <span className="text-slate-500" aria-hidden="true">·</span>
          <span className="font-telemetry text-[11px] font-semibold text-amber-300">
            {atc.activeFrequency}
          </span>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="rounded p-1 text-slate-400 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
          title="Close ATC Radio (U)"
          aria-label="Close ATC Radio"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* Active Clearance Line */}
      <div className="mt-2 rounded bg-slate-900/80 border border-white/10 px-2.5 py-1.5 text-[11px] font-telemetry text-emerald-300">
        {atc.clearanceStatus}
      </div>

      {/* Target Runway Picker for ATC Requests */}
      <div className="mt-2 flex items-center justify-between gap-2">
        <span className="text-[10px] font-telemetry text-slate-400 uppercase">Target RWY</span>
        <div className="flex items-center gap-0.5 rounded bg-slate-900/80 p-0.5 border border-white/10">
          {RUNWAY_OPTIONS.map((rwyId) => (
            <button
              key={rwyId}
              type="button"
              onClick={() => setSelectedRunway(rwyId)}
              className={`rounded px-2 py-0.5 text-[10px] font-telemetry font-semibold transition-colors cursor-pointer ${
                selectedRunway === rwyId
                  ? 'bg-sky-500 text-slate-950'
                  : 'text-slate-300 hover:text-white'
              }`}
            >
              {RUNWAY_END_PRESETS[rwyId].shortLabel}
            </button>
          ))}
        </div>
      </div>

      {/* Working ATC Command Buttons */}
      <div className="mt-2 grid grid-cols-2 gap-1.5">
        {commands.map((c) => (
          <button
            key={c.id}
            type="button"
            onClick={() => onSendCommand(c.id, selectedRunway)}
            className={`rounded-md border px-2 py-1.5 text-left text-[11px] font-medium leading-tight transition-colors cursor-pointer ${
              c.accent ?? 'border-white/12 bg-slate-800/80 text-slate-200 hover:bg-slate-700/85 hover:text-white'
            }`}
          >
            {c.label}
          </button>
        ))}
      </div>

      {/* Live VHF Radio Transcript */}
      <div className="mt-2.5 pt-2 border-t border-white/10 max-h-36 overflow-y-auto space-y-1.5 pr-0.5">
        {atc.messages.map((m) => (
          <div key={m.id} className="text-[11px] leading-snug">
            <span
              className={`font-telemetry text-[10px] font-bold mr-1.5 ${
                m.sender === 'ATC' ? 'text-sky-300' : 'text-amber-300'
              }`}
            >
              {m.sender}
            </span>
            <span className="text-slate-200">{m.text}</span>
          </div>
        ))}
      </div>
    </div>
  );
}
