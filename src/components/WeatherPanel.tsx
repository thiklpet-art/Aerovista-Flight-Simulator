import { Cloud, CloudLightning, CloudRain, Sun, X } from 'lucide-react';

interface WeatherPanelProps {
  rainIntensity: number; // 0..1
  cloudCoverage: number; // 0..1
  onChangeRain: (value: number) => void;
  onChangeClouds: (value: number) => void;
  onClose: () => void;
}

export function getRainLabel(rain: number): string {
  if (rain < 0.04) return 'Trocken';
  if (rain < 0.32) return 'Nieselregen';
  if (rain < 0.68) return 'Regen';
  if (rain < 0.82) return 'Starkregen';
  return 'Gewitter';
}

export function getCloudLabel(clouds: number): string {
  if (clouds < 0.05) return 'Wolkenlos';
  if (clouds < 0.30) return 'Leicht bewölkt';
  if (clouds < 0.62) return 'Aufgelockert';
  if (clouds < 0.85) return 'Stark bewölkt';
  return 'Bedeckt';
}

const WEATHER_PRESETS: Array<{ label: string; rain: number; clouds: number }> = [
  { label: 'Klar', rain: 0, clouds: 0.08 },
  { label: 'Bewölkt', rain: 0, clouds: 0.68 },
  { label: 'Regen', rain: 0.56, clouds: 0.84 },
  { label: 'Gewitter', rain: 0.96, clouds: 1.0 },
];

export function WeatherPanel({
  rainIntensity,
  cloudCoverage,
  onChangeRain,
  onChangeClouds,
  onClose,
}: WeatherPanelProps) {
  const rainPct = Math.round(rainIntensity * 100);
  const cloudPct = Math.round(cloudCoverage * 100);

  const RainIcon =
    rainIntensity >= 0.72 ? CloudLightning : rainIntensity >= 0.04 ? CloudRain : Sun;

  return (
    <div className="hud-panel pointer-events-auto w-[285px] rounded-xl p-3 text-slate-100">
      <div className="flex items-center justify-between gap-2 pb-2 border-b border-white/10">
        <div className="flex items-center gap-1.5">
          <RainIcon
            className={`w-4 h-4 ${
              rainIntensity >= 0.72
                ? 'text-amber-300'
                : rainIntensity >= 0.04
                  ? 'text-sky-300'
                  : 'text-amber-300'
            }`}
          />
          <span className="font-display text-xs font-semibold tracking-wider uppercase text-slate-100">
            Wetter &amp; Wolken
          </span>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="rounded p-1 text-slate-400 hover:bg-white/10 hover:text-white transition-colors cursor-pointer"
          aria-label="Wetter-Panel schließen"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* Slider 1: Wetter / Regen */}
      <div className="mt-2.5 hud-subpanel rounded-lg px-2.5 py-2">
        <div className="flex items-center justify-between text-[11px]">
          <span className="flex items-center gap-1.5 font-medium text-slate-200">
            <CloudRain className="w-3.5 h-3.5 text-sky-300" />
            <span>Wetter / Regen</span>
          </span>
          <span className="font-telemetry font-semibold text-sky-200">
            {getRainLabel(rainIntensity)} · {rainPct}%
          </span>
        </div>
        <input
          type="range"
          min={0}
          max={100}
          value={rainPct}
          onChange={(e) => onChangeRain(Number(e.target.value) / 100)}
          aria-label="Wetter und Regen Intensität"
          className="mt-2 w-full h-1.5 accent-sky-400 cursor-pointer"
        />
        <div className="mt-1 flex items-center justify-between text-[10px] font-telemetry text-slate-400">
          <span>Trocken</span>
          <span>Regen</span>
          <span>Gewitter</span>
        </div>
      </div>

      {/* Slider 2: Wolken */}
      <div className="mt-2 hud-subpanel rounded-lg px-2.5 py-2">
        <div className="flex items-center justify-between text-[11px]">
          <span className="flex items-center gap-1.5 font-medium text-slate-200">
            <Cloud className="w-3.5 h-3.5 text-slate-200" />
            <span>Wolken</span>
          </span>
          <span className="font-telemetry font-semibold text-slate-100">
            {getCloudLabel(cloudCoverage)} · {cloudPct}%
          </span>
        </div>
        <input
          type="range"
          min={0}
          max={100}
          value={cloudPct}
          onChange={(e) => onChangeClouds(Number(e.target.value) / 100)}
          aria-label="Wolkenbedeckung"
          className="mt-2 w-full h-1.5 accent-amber-400 cursor-pointer"
        />
        <div className="mt-1 flex items-center justify-between text-[10px] font-telemetry text-slate-400">
          <span>Wolkenlos</span>
          <span>Aufgelockert</span>
          <span>Bedeckt</span>
        </div>
      </div>

      {/* Quick Weather Presets */}
      <div className="mt-2.5 grid grid-cols-4 gap-1">
        {WEATHER_PRESETS.map((preset) => {
          const isMatch =
            Math.abs(rainIntensity - preset.rain) < 0.08 && Math.abs(cloudCoverage - preset.clouds) < 0.12;
          return (
            <button
              key={preset.label}
              type="button"
              onClick={() => {
                onChangeRain(preset.rain);
                onChangeClouds(preset.clouds);
              }}
              className={`rounded-md border px-1.5 py-1 text-[10px] font-telemetry font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                isMatch
                  ? 'border-sky-400/70 bg-sky-500/25 text-sky-100'
                  : 'border-white/12 bg-slate-900/75 text-slate-300 hover:bg-slate-800/80 hover:text-white'
              }`}
            >
              {preset.label}
            </button>
          );
        })}
      </div>
    </div>
  );
}
