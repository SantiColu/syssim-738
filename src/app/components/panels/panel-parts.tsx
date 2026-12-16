"use client";

import { type ReactNode } from "react";

/**
 * Gauge coordinate rounded to 0.01: server and client trig can differ in the
 * last digit, which breaks hydration.
 */
export const gaugeCoord = (n: number) => Math.round(n * 100) / 100;

export function Screw({ className = "" }: { className?: string }) {
  return <i className={`ap-screw ${className}`} />;
}

export function Placard({
  children,
  color = "amber",
  lit = true,
}: {
  children: ReactNode;
  color?: "amber" | "green" | "blue" | "red";
  /** Annunciator lights can go dark; plain placards stay lit. */
  lit?: boolean;
}) {
  return <div className={`ap-placard ap-${color}${lit ? "" : " ap-unlit"}`}>{children}</div>;
}

/** Needle swing to the first / last tick of the scale. */
const VALVE_INDICATOR_HALF_SWEEP_DEG = 70;

export function ValvePositionIndicator({ position = 0 }: { position?: number }) {
  // position from -1 (CLOSE) to 1 (OPEN), 0 is middle; the ends land on the
  // end ticks of the scale
  const needleAngle = position * VALVE_INDICATOR_HALF_SWEEP_DEG;
  const ticks = Array.from({ length: 15 }, (_, index) => {
    const radians = ((-VALVE_INDICATOR_HALF_SWEEP_DEG + index * 10) * Math.PI) / 180;
    return {
      x1: gaugeCoord(75 + Math.sin(radians) * 43),
      y1: gaugeCoord(76 - Math.cos(radians) * 43),
      x2: gaugeCoord(75 + Math.sin(radians) * 57),
      y2: gaugeCoord(76 - Math.cos(radians) * 57),
      dx: gaugeCoord(75 + Math.sin(radians) * 39),
      dy: gaugeCoord(76 - Math.cos(radians) * 39),
    };
  });
  return (
    <svg
      className="valve-position-indicator"
      viewBox="0 0 150 92"
      aria-label="Outflow valve position indicator"
    >
      <path
        d="M7 79 A68 68 0 0 1 143 79 Q143 89 133 89 H17 Q7 89 7 79Z"
        fill="#050505"
      />
      <path
        d="M25 74 A52 52 0 0 1 125 74 Q124 80 116 80 H34 Q26 80 25 74Z"
        fill="#947257"
      />
      {ticks.map((tick, index) => (
        <g key={index}>
          <line
            x1={tick.x1}
            y1={tick.y1}
            x2={tick.x2}
            y2={tick.y2}
            stroke="white"
            strokeWidth="2"
          />
          <circle cx={tick.dx} cy={tick.dy} r="2.2" fill="#66f5a5" />
        </g>
      ))}
      {/* Needle */}
      <line
        x1="75"
        y1="76"
        x2="75"
        y2="24"
        stroke="#ffffff"
        strokeWidth="2.5"
        style={{
          transformOrigin: "75px 76px",
          transform: `rotate(${needleAngle}deg)`,
          transition: "transform 0.3s cubic-bezier(0.2, 0, 0, 1)",
        }}
      />
      <circle
        cx="75"
        cy="76"
        r="4.5"
        fill="#222"
        stroke="#fff"
        strokeWidth="1.5"
      />
    </svg>
  );
}

// Segmentos encendidos de cada dígito (a b c d e f g, sentido horario desde arriba y el del medio)
const SEGMENTS_ON: Record<string, string> = {
  "0": "abcdef",
  "1": "bc",
  "2": "abged",
  "3": "abgcd",
  "4": "fgbc",
  "5": "afgcd",
  "6": "afgedc",
  "7": "abc",
  "8": "abcdefg",
  "9": "abcdfg",
  "-": "g",
  " ": "",
};
// Segmentos de un dígito de 10 x 18 (inclinado después con skew), como polígonos con punta
const SEGMENT_PATHS: Record<string, string> = {
  a: "M2 1 L8 1 L9 2 L8 3 L2 3 L1 2 Z",
  b: "M9 2.5 L10 3.5 L10 8 L9 9 L8 8 L8 3.5 Z",
  c: "M9 9.5 L10 10.5 L10 15 L9 16 L8 15 L8 10.5 Z",
  d: "M2 15.5 L8 15.5 L9 16.5 L8 17.5 L2 17.5 L1 16.5 Z",
  e: "M1 9.5 L2 10.5 L2 15 L1 16 L0 15 L0 10.5 Z",
  f: "M1 2.5 L2 3.5 L2 8 L1 9 L0 8 L0 3.5 Z",
  g: "M2 8.25 L8 8.25 L9 9.25 L8 10.25 L2 10.25 L1 9.25 Z",
};

/**
 * Visor LED de 7 segmentos (ámbar): `text` alineado a la derecha en `digits`
 * posiciones; los segmentos apagados quedan apenas visibles, como en un
 * indicador real. Vacío o `null`: visor apagado.
 */
export function SevenSegmentDisplay({
  text,
  digits,
  color = "#ff9a1f",
  className,
}: {
  text: string | null;
  digits: number;
  color?: string;
  className?: string;
}) {
  const shown = (text ?? "").slice(-digits).padStart(digits, " ");
  const pitch = 12;
  return (
    <svg className={className} viewBox={`-1 0 ${digits * pitch + 1} 19`} aria-hidden="true">
      {[...shown].map((char, i) => {
        const on = SEGMENTS_ON[char] ?? "";
        return (
          <g key={i} transform={`translate(${i * pitch + 1} 0) skewX(-6)`}>
            {Object.entries(SEGMENT_PATHS).map(([segment, d]) => (
              <path key={segment} d={d} fill={on.includes(segment) ? color : "#2a1a08"} />
            ))}
          </g>
        );
      })}
    </svg>
  );
}
