import type { DieEntity, DieFaces, FaceValue } from '../engine/types';

const PIP_POSITIONS: Record<FaceValue, Array<[number, number]>> = {
  1: [[50, 50]],
  2: [
    [28, 28],
    [72, 72],
  ],
  3: [
    [26, 26],
    [50, 50],
    [74, 74],
  ],
  4: [
    [28, 28],
    [72, 28],
    [28, 72],
    [72, 72],
  ],
  5: [
    [26, 26],
    [74, 26],
    [50, 50],
    [26, 74],
    [74, 74],
  ],
  6: [
    [28, 24],
    [72, 24],
    [28, 50],
    [72, 50],
    [28, 76],
    [72, 76],
  ],
};

const FACE_UI_TINTS: Record<
  FaceValue,
  { bg: string; bgMuted: string; stroke: string; pip: string; pipCore: string }
> = {
  1: { bg: '#3b1120', bgMuted: '#240b14', stroke: '#fb7185', pip: '#ff2a55', pipCore: '#ffe4e6' },
  2: { bg: '#0e3447', bgMuted: '#091f2b', stroke: '#38bdf8', pip: '#22d3ee', pipCore: '#ecfeff' },
  3: { bg: '#0d3b2c', bgMuted: '#08241b', stroke: '#34d399', pip: '#34d399', pipCore: '#ecfdf5' },
  4: { bg: '#472f0b', bgMuted: '#291b07', stroke: '#fbbf24', pip: '#fbbf24', pipCore: '#fffbeb' },
  5: { bg: '#311754', bgMuted: '#1c0e33', stroke: '#c084fc', pip: '#c084fc', pipCore: '#faf5ff' },
  6: { bg: '#471237', bgMuted: '#290a20', stroke: '#f472b6', pip: '#f472b6', pipCore: '#fdf2f8' },
};

export function PipFaceSvg({
  value,
  size = 34,
  highlight = false,
  muted = false,
}: {
  value: FaceValue;
  size?: number;
  highlight?: boolean;
  muted?: boolean;
}) {
  const pips = PIP_POSITIONS[value];
  const tint = FACE_UI_TINTS[value];
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 100 100"
      aria-label={`Face ${value}`}
      className="shrink-0"
    >
      <rect
        x="4"
        y="4"
        width="92"
        height="92"
        rx="18"
        fill={muted ? tint.bgMuted : tint.bg}
        stroke={highlight ? tint.stroke : muted ? `${tint.stroke}77` : tint.stroke}
        strokeWidth={highlight ? '7' : '5'}
      />
      {pips.map(([cx, cy], idx) => (
        <g key={idx}>
          <circle
            cx={cx}
            cy={cy}
            r={value === 1 ? 16 : 11}
            fill={tint.pip}
            opacity={muted ? 0.85 : 1}
          />
          <circle
            cx={cx}
            cy={cy}
            r={value === 1 ? 7 : 4.5}
            fill={tint.pipCore}
            opacity={muted ? 0.75 : 0.96}
          />
        </g>
      ))}
    </svg>
  );
}

interface DieCompassProps {
  selectedDie: DieEntity | null;
  contextLabel: string;
}

export function DieCompass({ selectedDie, contextLabel }: DieCompassProps) {
  if (!selectedDie) {
    return (
      <div
        data-testid="die-compass"
        className="bg-[#0e1623]/92 border border-slate-700/80 rounded-lg px-3 py-2.5 text-xs text-slate-300 w-[162px] sm:w-[184px]"
      >
        <div className="font-display font-semibold text-[11px] tracking-wider text-slate-400 uppercase mb-1">
          Deck Level
        </div>
        <p className="text-[11px] sm:text-[12px] leading-snug text-slate-300">
          Walk into an active die to push it, or step onto a rising die to board.
        </p>
      </div>
    );
  }

  const faces: DieFaces = selectedDie.faces;
  const stateTag =
    selectedDie.state === 'sinking'
      ? 'Sinking'
      : selectedDie.state === 'rising'
        ? 'Rising'
        : 'Active';

  return (
    <div
      data-testid="die-compass"
      data-top-face={faces.top}
      className="bg-[#0e1623]/92 border border-slate-700/80 rounded-lg p-2 sm:p-2.5 w-[162px] sm:w-[184px]"
    >
      <div className="flex items-center justify-between text-[11px] mb-1.5">
        <span className="font-display font-semibold tracking-wider text-amber-400 uppercase">
          {contextLabel}
        </span>
        <span className="font-mono-num text-slate-400">{stateTag}</span>
      </div>

      {/* Cross Net: Top center + 4 Side faces (N/S/E/W) */}
      <div className="grid grid-cols-3 gap-1 items-center justify-items-center">
        <div />
        <div className="flex flex-col items-center">
          <span className="text-[10px] font-mono-num text-slate-400 leading-none mb-0.5">N</span>
          <PipFaceSvg value={faces.north} size={28} muted />
        </div>
        <div />

        <div className="flex items-center gap-1">
          <span className="text-[10px] font-mono-num text-slate-400">W</span>
          <PipFaceSvg value={faces.west} size={28} muted />
        </div>
        <div className="flex flex-col items-center">
          <PipFaceSvg value={faces.top} size={38} highlight />
        </div>
        <div className="flex items-center gap-1">
          <PipFaceSvg value={faces.east} size={28} muted />
          <span className="text-[10px] font-mono-num text-slate-400">E</span>
        </div>

        <div />
        <div className="flex flex-col items-center">
          <PipFaceSvg value={faces.south} size={28} muted />
          <span className="text-[10px] font-mono-num text-slate-400 leading-none mt-0.5">S</span>
        </div>
        <div />
      </div>

      {/* Next-top roll helper */}
      <div className="mt-1.5 pt-1.5 border-t border-slate-800 flex items-center justify-between text-[11px] font-mono-num text-slate-300">
        <span>↑{faces.south}</span>
        <span>↓{faces.north}</span>
        <span>←{faces.east}</span>
        <span>→{faces.west}</span>
      </div>
    </div>
  );
}
