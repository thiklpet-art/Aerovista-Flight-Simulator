interface ArtificialHorizonProps {
  pitchDeg: number;
  rollDeg: number;
  isStalling: boolean;
}

const BANK_TICKS = [-60, -45, -30, -20, -10, 0, 10, 20, 30, 45, 60];
const PITCH_MARKS = [-30, -20, -10, 10, 20, 30];

export function ArtificialHorizon({ pitchDeg, rollDeg, isStalling }: ArtificialHorizonProps) {
  // Clamp visual pitch displacement so sky/ground transition remains crisp
  const clampedPitch = Math.max(-42, Math.min(42, pitchDeg));
  const pxPerDeg = 1.65;
  const pitchOffsetY = clampedPitch * pxPerDeg;
  // Horizon rotates opposite to aircraft bank angle
  const horizonRotation = -rollDeg;

  return (
    <div className="relative flex flex-col items-center">
      <svg
        viewBox="0 0 156 156"
        className="w-[126px] h-[126px] sm:w-[138px] sm:h-[138px] shrink-0"
        role="img"
        aria-label={`Artificial horizon: pitch ${Math.round(pitchDeg)} degrees, roll ${Math.round(rollDeg)} degrees`}
      >
        <defs>
          <clipPath id="attitude-clip">
            <circle cx="78" cy="78" r="66" />
          </clipPath>
          <linearGradient id="sky-grad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#164e85" />
            <stop offset="100%" stopColor="#3582c4" />
          </linearGradient>
          <linearGradient id="ground-grad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#7a4e2b" />
            <stop offset="100%" stopColor="#462b16" />
          </linearGradient>
        </defs>

        {/* Outer instrument bezel */}
        <circle
          cx="78"
          cy="78"
          r="72"
          fill="#0a101b"
          stroke={isStalling ? '#ef4444' : 'rgba(226, 232, 240, 0.25)'}
          strokeWidth="2"
        />

        {/* Rotating + Translating Sky & Earth Sphere */}
        <g clipPath="url(#attitude-clip)">
          <g transform={`translate(78, 78) rotate(${horizonRotation}) translate(0, ${pitchOffsetY})`}>
            {/* Sky */}
            <rect x="-150" y="-180" width="300" height="180" fill="url(#sky-grad)" />
            {/* Ground */}
            <rect x="-150" y="0" width="300" height="180" fill="url(#ground-grad)" />
            {/* Horizon Line */}
            <line x1="-150" y1="0" x2="150" y2="0" stroke="#f8fafc" strokeWidth="1.6" />

            {/* Pitch Ladder */}
            {PITCH_MARKS.map((deg) => {
              const y = -deg * pxPerDeg;
              const halfWidth = Math.abs(deg) % 20 === 0 ? 22 : 13;
              return (
                <g key={deg}>
                  <line
                    x1={-halfWidth}
                    y1={y}
                    x2={halfWidth}
                    y2={y}
                    stroke="#f1f5f9"
                    strokeWidth="1.2"
                    strokeDasharray={deg < 0 ? '3 2' : undefined}
                  />
                  {Math.abs(deg) % 10 === 0 && (
                    <>
                      <text
                        x={halfWidth + 4}
                        y={y + 3}
                        fill="#e2e8f0"
                        fontSize="7.5"
                        fontFamily="JetBrains Mono, monospace"
                      >
                        {Math.abs(deg)}
                      </text>
                      <text
                        x={-halfWidth - 13}
                        y={y + 3}
                        fill="#e2e8f0"
                        fontSize="7.5"
                        fontFamily="JetBrains Mono, monospace"
                      >
                        {Math.abs(deg)}
                      </text>
                    </>
                  )}
                </g>
              );
            })}
          </g>

          {/* Bank Angle Scale Arc (Top) */}
          <g transform="translate(78, 78)">
            {BANK_TICKS.map((ang) => {
              const major = ang === 0 || Math.abs(ang) === 30 || Math.abs(ang) === 60;
              const rOuter = 63;
              const rInner = major ? 56 : 59;
              const rad = ((ang - 90) * Math.PI) / 180;
              return (
                <line
                  key={ang}
                  x1={Math.cos(rad) * rInner}
                  y1={Math.sin(rad) * rInner}
                  x2={Math.cos(rad) * rOuter}
                  y2={Math.sin(rad) * rOuter}
                  stroke={ang === 0 ? '#f59e0b' : 'rgba(241,245,249,0.75)'}
                  strokeWidth={major ? 1.5 : 1}
                />
              );
            })}

            {/* Rotating Roll Pointer Triangle */}
            <g transform={`rotate(${horizonRotation})`}>
              <polygon points="0,-55 -4,-48 4,-48" fill="#f59e0b" />
            </g>
          </g>
        </g>

        {/* Fixed Center Aircraft Reference Wings */}
        <g stroke="#f59e0b" strokeWidth="2.4" strokeLinecap="round" fill="none">
          <path d="M 46 78 L 65 78 L 65 83" />
          <path d="M 110 78 L 91 78 L 91 83" />
        </g>
        <circle cx="78" cy="78" r="2.2" fill="#f59e0b" />
      </svg>

      {/* Compact Pitch / Roll Digital Readout */}
      <div className="mt-1 flex items-center gap-2.5 text-[11px] font-telemetry text-slate-300">
        <span>
          P <strong className="text-slate-100">{pitchDeg >= 0 ? `+${pitchDeg.toFixed(0)}` : pitchDeg.toFixed(0)}°</strong>
        </span>
        <span className="text-slate-500" aria-hidden="true">/</span>
        <span>
          R <strong className="text-slate-100">{rollDeg >= 0 ? `+${rollDeg.toFixed(0)}` : rollDeg.toFixed(0)}°</strong>
        </span>
      </div>
    </div>
  );
}
