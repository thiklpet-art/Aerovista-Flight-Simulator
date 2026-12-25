import { Check, Gamepad2, RotateCcw, Sliders, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type {
  HotasButtonAction,
  HotasConfig,
  HotasDeviceRole,
  HotasDiagnostics,
} from '../sim/hotas';

interface HotasSettingsModalProps {
  config: HotasConfig;
  getDiagnostics: () => HotasDiagnostics;
  onChangeConfig: (next: HotasConfig) => void;
  onApplyX56Preset: () => void;
  onClose: () => void;
}

type AxisKey = 'roll' | 'pitch' | 'yaw' | 'throttle';

const BUTTON_ACTIONS: Array<{ key: HotasButtonAction; label: string; x56Hint: string }> = [
  { key: 'cannon', label: '20mm Vulcan Cannon (Hold)', x56Hint: 'Stick Trigger' },
  { key: 'rocket', label: 'Launch Rocket (F-16)', x56Hint: 'Stick Button A' },
  { key: 'gear', label: 'Landing Gear (737 / F-16)', x56Hint: 'Stick Button C' },
  { key: 'flaps', label: 'Toggle Flaps', x56Hint: 'Stick Pinky Switch' },
  { key: 'brakes', label: 'Wheel Brakes (Hold)', x56Hint: 'Stick Pinky Lever' },
  { key: 'camera', label: 'Switch Camera View', x56Hint: 'Stick Button B' },
  { key: 'rearm', label: 'Rearm F-16 Ordnance', x56Hint: 'Throttle Button E' },
];

export function HotasSettingsModal({
  config,
  getDiagnostics,
  onChangeConfig,
  onApplyX56Preset,
  onClose,
}: HotasSettingsModalProps) {
  const [diag, setDiag] = useState<HotasDiagnostics>(() => getDiagnostics());
  const [learningAxis, setLearningAxis] = useState<AxisKey | null>(null);
  const [learningButton, setLearningButton] = useState<HotasButtonAction | null>(null);

  const axisBaselineRef = useRef<{ stick: number[]; throttle: number[] } | null>(null);
  const buttonBaselineRef = useRef<{ stick: Set<number>; throttle: Set<number> } | null>(null);
  const configRef = useRef(config);
  configRef.current = config;

  // Close on Escape unless currently cancelling a bind
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code === 'Escape') {
        if (learningAxis || learningButton) {
          setLearningAxis(null);
          setLearningButton(null);
        } else {
          onClose();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [learningAxis, learningButton, onClose]);

  // Poll live stick & throttle axes/buttons at ~20 Hz for visual meters and 1-click learning
  useEffect(() => {
    const timer = window.setInterval(() => {
      const snap = getDiagnostics();
      setDiag(snap);

      // 1-click "Move axis to detect"
      if (learningAxis && axisBaselineRef.current) {
        const base = axisBaselineRef.current;
        let detected: { device: HotasDeviceRole; axis: number } | null = null;
        let maxDelta = 0.36;

        snap.stickRawAxes.forEach((val, idx) => {
          const prev = base.stick[idx] ?? 0;
          const delta = Math.abs(val - prev);
          if (delta > maxDelta) {
            maxDelta = delta;
            detected = { device: 'stick', axis: idx };
          }
        });
        snap.throttleRawAxes.forEach((val, idx) => {
          const prev = base.throttle[idx] ?? 0;
          const delta = Math.abs(val - prev);
          if (delta > maxDelta) {
            maxDelta = delta;
            detected = { device: 'throttle', axis: idx };
          }
        });

        if (detected) {
          const found = detected as { device: HotasDeviceRole; axis: number };
          const cur = configRef.current;
          const next: HotasConfig = {
            ...cur,
            [learningAxis]: {
              ...cur[learningAxis],
              device: found.device,
              axis: found.axis,
            },
          };
          onChangeConfig(next);
          setLearningAxis(null);
          axisBaselineRef.current = null;
        }
      }

      // 1-click "Press button to bind"
      if (learningButton && buttonBaselineRef.current) {
        const base = buttonBaselineRef.current;
        const newStickBtn = snap.stickPressedButtons.find((b) => !base.stick.has(b));
        const newThrottleBtn = snap.throttlePressedButtons.find((b) => !base.throttle.has(b));
        if (newStickBtn !== undefined || newThrottleBtn !== undefined) {
          const cur = configRef.current;
          const binding =
            newStickBtn !== undefined
              ? { device: 'stick' as const, button: newStickBtn }
              : { device: 'throttle' as const, button: newThrottleBtn! };
          onChangeConfig({
            ...cur,
            buttons: {
              ...cur.buttons,
              [learningButton]: binding,
            },
          });
          setLearningButton(null);
          buttonBaselineRef.current = null;
        }
      }
    }, 50);

    return () => window.clearInterval(timer);
  }, [getDiagnostics, learningAxis, learningButton, onChangeConfig]);

  const startAxisLearn = (key: AxisKey) => {
    if (learningAxis === key) {
      setLearningAxis(null);
      axisBaselineRef.current = null;
      return;
    }
    setLearningButton(null);
    const snap = getDiagnostics();
    axisBaselineRef.current = {
      stick: [...snap.stickRawAxes],
      throttle: [...snap.throttleRawAxes],
    };
    setLearningAxis(key);
  };

  const startButtonLearn = (action: HotasButtonAction) => {
    if (learningButton === action) {
      setLearningButton(null);
      buttonBaselineRef.current = null;
      return;
    }
    setLearningAxis(null);
    const snap = getDiagnostics();
    buttonBaselineRef.current = {
      stick: new Set(snap.stickPressedButtons),
      throttle: new Set(snap.throttlePressedButtons),
    };
    setLearningButton(action);
  };

  const updateAxis = (key: AxisKey, patch: Partial<HotasConfig[AxisKey]>) => {
    onChangeConfig({
      ...config,
      [key]: { ...config[key], ...patch },
    });
  };

  const axisRows: Array<{
    key: AxisKey;
    label: string;
    value: number | null;
    isThrottle?: boolean;
  }> = [
    { key: 'roll', label: 'Roll (Ailerons)', value: diag.processed.roll },
    { key: 'pitch', label: 'Pitch (Elevator)', value: diag.processed.pitch },
    { key: 'yaw', label: 'Yaw (Stick Twist)', value: config.yawEnabled ? diag.processed.yaw : 0 },
    {
      key: 'throttle',
      label: 'Throttle Lever',
      value: diag.processed.throttlePct,
      isThrottle: true,
    },
  ];

  const anyConnected = diag.devices.length > 0;

  return (
    <div
      className="fixed inset-0 z-40 flex items-center justify-center bg-slate-950/75 p-3 sm:p-5"
      onClick={onClose}
    >
      <div
        className="hud-panel pointer-events-auto w-full max-w-2xl max-h-[90vh] flex flex-col rounded-xl text-slate-100 shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label="Logitech X56 H.O.T.A.S. Controller Settings"
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-3 border-b border-white/12 px-5 py-3.5 shrink-0">
          <div className="flex items-center gap-2.5">
            <Gamepad2 className="w-5 h-5 text-emerald-400 shrink-0" />
            <div>
              <h2 className="font-display text-base font-bold tracking-wide text-white leading-tight">
                Logitech X56 H.O.T.A.S. &amp; Joystick Settings
              </h2>
              <p className="text-[11px] text-slate-400 leading-tight mt-0.5">
                Dual-USB Flight Stick + Throttle Quadrant · saved automatically in this browser
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onApplyX56Preset}
              className="inline-flex items-center gap-1.5 rounded-md border border-sky-400/45 bg-sky-500/18 hover:bg-sky-500/30 px-2.5 py-1.5 text-xs font-medium text-sky-100 transition-colors cursor-pointer whitespace-nowrap"
              title="Restore default Logitech X56 Rhino Stick & Throttle mappings"
            >
              <RotateCcw className="w-3.5 h-3.5 text-sky-300" />
              <span>X56 Preset</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close HOTAS settings"
              className="rounded-md p-1.5 text-slate-400 hover:bg-white/10 hover:text-white transition-colors cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Scrollable Content */}
        <div className="overflow-y-auto px-5 py-4 space-y-4">
          {/* Enable Toggle & Device Detection */}
          <div className="space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={config.enabled}
                  onChange={(e) => onChangeConfig({ ...config, enabled: e.target.checked })}
                  className="accent-emerald-400 w-4 h-4 cursor-pointer"
                />
                <span>Enable Joystick / H.O.T.A.S. flight controls</span>
              </label>

              <span className="font-telemetry text-[11px] text-slate-400">
                {diag.devices.length} USB {diag.devices.length === 1 ? 'controller' : 'controllers'} detected
              </span>
            </div>

            {!anyConnected ? (
              <div className="rounded-lg border border-amber-400/40 bg-amber-500/10 px-3.5 py-2.5 text-xs text-amber-100 leading-relaxed">
                <strong>No joystick active yet.</strong> Plug in both USB cables of your{' '}
                <strong>Logitech X56</strong> (Stick + Throttle), then <strong>move the stick or press the trigger once</strong>{' '}
                so your browser wakes up the controllers.
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {/* Stick Device Assignment */}
                <div className="hud-subpanel rounded-lg p-2.5">
                  <div className="flex items-center justify-between gap-2 text-[11px]">
                    <span className="text-slate-400 font-telemetry uppercase">Flight Stick</span>
                    {diag.stickDevice ? (
                      <span className="text-emerald-300 font-telemetry font-semibold">
                        {diag.stickDevice.axisCount} axes · {diag.stickDevice.buttonCount} btns
                      </span>
                    ) : (
                      <span className="text-amber-300 font-telemetry">Not detected</span>
                    )}
                  </div>
                  <select
                    value={config.stickDeviceId ?? ''}
                    onChange={(e) =>
                      onChangeConfig({ ...config, stickDeviceId: e.target.value || null })
                    }
                    className="mt-1.5 w-full rounded bg-slate-900 border border-white/15 px-2 py-1 text-xs text-slate-100 outline-none focus:border-sky-400"
                  >
                    <option value="">
                      Auto-Detect ({diag.stickDevice ? diag.stickDevice.label : 'None'})
                    </option>
                    {diag.devices.map((d) => (
                      <option key={`stick-${d.index}-${d.id}`} value={d.id}>
                        {d.label}
                      </option>
                    ))}
                  </select>
                </div>

                {/* Throttle Device Assignment */}
                <div className="hud-subpanel rounded-lg p-2.5">
                  <div className="flex items-center justify-between gap-2 text-[11px]">
                    <span className="text-slate-400 font-telemetry uppercase">Throttle Quadrant</span>
                    {diag.throttleDevice ? (
                      <span className="text-emerald-300 font-telemetry font-semibold">
                        {diag.throttleDevice.axisCount} axes · {diag.throttleDevice.buttonCount} btns
                      </span>
                    ) : (
                      <span className="text-amber-300 font-telemetry">Not detected</span>
                    )}
                  </div>
                  <select
                    value={config.throttleDeviceId ?? ''}
                    onChange={(e) =>
                      onChangeConfig({ ...config, throttleDeviceId: e.target.value || null })
                    }
                    className="mt-1.5 w-full rounded bg-slate-900 border border-white/15 px-2 py-1 text-xs text-slate-100 outline-none focus:border-sky-400"
                  >
                    <option value="">
                      Auto-Detect ({diag.throttleDevice ? diag.throttleDevice.label : 'None'})
                    </option>
                    {diag.devices.map((d) => (
                      <option key={`thr-${d.index}-${d.id}`} value={d.id}>
                        {d.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            )}
          </div>

          {/* Flight Axes & Live Calibration */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-1.5 text-xs font-display font-semibold tracking-wide text-slate-200 uppercase">
                <Sliders className="w-3.5 h-3.5 text-sky-400" />
                <span>Flight Axes &amp; Live Monitor</span>
              </div>
              <span className="text-[11px] text-slate-400">
                Click <strong>Detect</strong> &amp; move any stick or lever to auto-assign
              </span>
            </div>

            <div className="space-y-2">
              {axisRows.map((row) => {
                const binding = config[row.key];
                const isLearning = learningAxis === row.key;
                const valNum = row.value ?? 0;

                return (
                  <div
                    key={row.key}
                    className={`hud-subpanel rounded-lg px-3 py-2 flex flex-col gap-1.5 ${
                      isLearning ? 'border-amber-400/80' : ''
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-medium text-slate-100 min-w-[125px]">
                          {row.label}
                        </span>
                        {row.key === 'yaw' && (
                          <label className="inline-flex items-center gap-1 text-[11px] text-slate-300 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={config.yawEnabled}
                              onChange={(e) =>
                                onChangeConfig({ ...config, yawEnabled: e.target.checked })
                              }
                              className="accent-sky-400 cursor-pointer"
                            />
                            <span>On</span>
                          </label>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-telemetry">
                        <select
                          value={binding.device}
                          onChange={(e) =>
                            updateAxis(row.key, { device: e.target.value as HotasDeviceRole })
                          }
                          aria-label={`${row.label} device`}
                          className="rounded bg-slate-900 border border-white/15 px-1.5 py-0.5 text-slate-200"
                        >
                          <option value="stick">Stick</option>
                          <option value="throttle">Throttle</option>
                        </select>

                        <select
                          value={binding.axis}
                          onChange={(e) => updateAxis(row.key, { axis: Number(e.target.value) })}
                          aria-label={`${row.label} axis index`}
                          className="rounded bg-slate-900 border border-white/15 px-1.5 py-0.5 text-slate-200"
                        >
                          {Array.from({ length: 10 }).map((_, idx) => (
                            <option key={idx} value={idx}>
                              Axis {idx}
                            </option>
                          ))}
                        </select>

                        <label className="inline-flex items-center gap-1 text-slate-300 cursor-pointer px-1">
                          <input
                            type="checkbox"
                            checked={binding.invert}
                            onChange={(e) => updateAxis(row.key, { invert: e.target.checked })}
                            className="accent-amber-400 cursor-pointer"
                          />
                          <span>Invert</span>
                        </label>

                        <button
                          type="button"
                          onClick={() => startAxisLearn(row.key)}
                          disabled={!anyConnected}
                          className={`rounded px-2 py-0.5 font-semibold transition-colors cursor-pointer disabled:opacity-40 ${
                            isLearning
                              ? 'bg-amber-400 text-slate-950'
                              : 'bg-slate-800 hover:bg-slate-700 text-sky-300 border border-white/10'
                          }`}
                        >
                          {isLearning ? 'Move lever...' : 'Detect'}
                        </button>
                      </div>
                    </div>

                    {/* Live Meter */}
                    <div className="flex items-center gap-2.5">
                      {row.isThrottle ? (
                        <div className="relative flex-1 h-2 rounded-full bg-slate-800 overflow-hidden">
                          <div
                            className="h-full bg-amber-400 transition-all duration-75"
                            style={{ width: `${row.value ?? 0}%` }}
                          />
                        </div>
                      ) : (
                        <div className="relative flex-1 h-2 rounded-full bg-slate-800 overflow-hidden">
                          <div className="absolute left-1/2 top-0 bottom-0 w-[1px] bg-slate-500" />
                          <div
                            className="absolute top-0 bottom-0 bg-emerald-400"
                            style={{
                              left: valNum >= 0 ? '50%' : `${50 + valNum * 50}%`,
                              width: `${Math.abs(valNum) * 50}%`,
                            }}
                          />
                        </div>
                      )}

                      <span className="font-telemetry text-[11px] text-slate-300 w-12 text-right">
                        {row.isThrottle
                          ? row.value === null
                            ? '—'
                            : `${row.value}%`
                          : `${valNum >= 0 ? '+' : ''}${Math.round(valNum * 100)}%`}
                      </span>
                    </div>

                    {/* X56 Dual Throttle Lever Mode Option */}
                    {row.isThrottle && (
                      <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-white/8 text-[11px] text-slate-400">
                        <div className="flex items-center gap-2">
                          <span>X56 Twin Lever Mode:</span>
                          <button
                            type="button"
                            onClick={() => onChangeConfig({ ...config, throttleMode: 'single' })}
                            className={`rounded px-2 py-0.5 font-telemetry cursor-pointer ${
                              config.throttleMode === 'single'
                                ? 'bg-sky-500/25 text-sky-200 border border-sky-400/50'
                                : 'bg-slate-800 text-slate-400 hover:text-slate-200'
                            }`}
                          >
                            Primary Lever
                          </button>
                          <button
                            type="button"
                            onClick={() => onChangeConfig({ ...config, throttleMode: 'dual_avg' })}
                            className={`rounded px-2 py-0.5 font-telemetry cursor-pointer ${
                              config.throttleMode === 'dual_avg'
                                ? 'bg-sky-500/25 text-sky-200 border border-sky-400/50'
                                : 'bg-slate-800 text-slate-400 hover:text-slate-200'
                            }`}
                          >
                            Dual Levers (Avg Ax {config.throttle.axis}+{config.throttleSecondAxis})
                          </button>
                        </div>
                        {diag.processed.throttleLocked && row.value !== null && (
                          <span className="text-amber-300 font-telemetry">
                            Move lever slightly to engage
                          </span>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            {/* Deadzone & Response Curve Sliders */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 pt-1">
              <div className="hud-subpanel rounded-lg px-3 py-2">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="text-slate-400">Stick Deadzone</span>
                  <span className="font-telemetry text-slate-100">
                    {Math.round(config.stickDeadzone * 100)}%
                  </span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={25}
                  step={1}
                  value={Math.round(config.stickDeadzone * 100)}
                  onChange={(e) =>
                    onChangeConfig({ ...config, stickDeadzone: Number(e.target.value) / 100 })
                  }
                  className="mt-1.5 w-full h-1.5 accent-emerald-400 cursor-pointer"
                />
              </div>

              <div className="hud-subpanel rounded-lg px-3 py-2">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="text-slate-400">Twist Deadzone</span>
                  <span className="font-telemetry text-slate-100">
                    {Math.round(config.yawDeadzone * 100)}%
                  </span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={30}
                  step={1}
                  value={Math.round(config.yawDeadzone * 100)}
                  onChange={(e) =>
                    onChangeConfig({ ...config, yawDeadzone: Number(e.target.value) / 100 })
                  }
                  className="mt-1.5 w-full h-1.5 accent-emerald-400 cursor-pointer"
                />
              </div>

              <div className="hud-subpanel rounded-lg px-3 py-2">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="text-slate-400">Curve (Expo)</span>
                  <span className="font-telemetry text-slate-100">{config.expo.toFixed(1)}</span>
                </div>
                <input
                  type="range"
                  min={10}
                  max={26}
                  step={1}
                  value={Math.round(config.expo * 10)}
                  onChange={(e) =>
                    onChangeConfig({ ...config, expo: Number(e.target.value) / 10 })
                  }
                  className="mt-1.5 w-full h-1.5 accent-sky-400 cursor-pointer"
                />
              </div>
            </div>
          </div>

          {/* Stick & Throttle Button Bindings */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-display font-semibold tracking-wide text-slate-200 uppercase">
                Stick &amp; Throttle Buttons
              </span>
              <span className="text-[11px] text-slate-400">
                Click <strong>Bind</strong> &amp; press any button on Stick or Throttle
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {BUTTON_ACTIONS.map(({ key, label, x56Hint }) => {
                const binding = config.buttons[key];
                const isListening = learningButton === key;
                const isPressedNow =
                  binding !== null &&
                  (binding.device === 'stick'
                    ? diag.stickPressedButtons.includes(binding.button)
                    : diag.throttlePressedButtons.includes(binding.button));

                return (
                  <div
                    key={key}
                    className={`hud-subpanel rounded-lg px-2.5 py-2 flex items-center justify-between gap-2 ${
                      isPressedNow ? 'border-emerald-400/75 bg-emerald-500/12' : ''
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-medium text-slate-100 truncate">{label}</div>
                      <div className="text-[10px] font-telemetry text-slate-400">
                        {binding
                          ? `${binding.device === 'stick' ? 'Stick' : 'Throttle'} Btn ${binding.button}`
                          : 'Unbound'}{' '}
                        <span className="text-slate-500">({x56Hint})</span>
                      </div>
                    </div>

                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => startButtonLearn(key)}
                        disabled={!anyConnected}
                        className={`rounded px-2 py-1 text-[11px] font-telemetry font-semibold transition-colors cursor-pointer disabled:opacity-40 ${
                          isListening
                            ? 'bg-amber-400 text-slate-950'
                            : 'bg-slate-800 hover:bg-slate-700 text-slate-200 border border-white/10'
                        }`}
                      >
                        {isListening ? 'Press...' : 'Bind'}
                      </button>
                      {binding && (
                        <button
                          type="button"
                          onClick={() =>
                            onChangeConfig({
                              ...config,
                              buttons: { ...config.buttons, [key]: null },
                            })
                          }
                          title="Clear button binding"
                          className="rounded px-1.5 py-1 text-[10px] font-telemetry text-slate-400 hover:text-rose-300 hover:bg-white/5 cursor-pointer"
                        >
                          ×
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between gap-3 border-t border-white/12 px-5 py-3 shrink-0 bg-slate-950/40">
          <span className="text-[11px] text-slate-400">
            Keyboard controls remain active alongside your Logitech X56 at all times.
          </span>
          <button
            type="button"
            onClick={onClose}
            className="inline-flex items-center gap-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 px-4 py-1.5 text-xs font-semibold text-slate-950 transition-colors cursor-pointer whitespace-nowrap"
          >
            <Check className="w-3.5 h-3.5" />
            <span>Done</span>
          </button>
        </div>
      </div>
    </div>
  );
}
