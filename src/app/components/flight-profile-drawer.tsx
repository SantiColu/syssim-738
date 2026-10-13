"use client";

import { useEffect, useRef, useState, type MouseEvent } from "react";
import {
  CRUISE_ALTITUDE_FT,
  FLIGHT_PHASES,
  nearestFlightPhase,
  profileAltitude,
  profileAltitudeFt,
} from "../simulation/flight/flight-phase";
import { useFlightPhase } from "../simulation/flight/flight-phase-store";

// Chart in its own units; the SVG scales uniformly so the airplane keeps its shape.
const W = 720;
const H = 150;
const PLOT_LEFT = 24;
const PLOT_RIGHT = 704;
const GROUND_Y = 122;
const CRUISE_Y = 30;

const chartX = (x: number) => PLOT_LEFT + x * (PLOT_RIGHT - PLOT_LEFT);
const chartY = (alt: number) => GROUND_Y - alt * (GROUND_Y - CRUISE_Y);

const profilePath = (from: number, to: number) => {
  const steps = Math.max(2, Math.ceil((to - from) * 300));
  return Array.from({ length: steps + 1 }, (_, i) => {
    const x = from + ((to - from) * i) / steps;
    return `${i === 0 ? "M" : "L"} ${chartX(x).toFixed(1)} ${chartY(profileAltitude(x)).toFixed(1)}`;
  }).join(" ");
};
const FULL_PROFILE = profilePath(0, 1);

// Each phase owns the stretch of profile halfway to its neighbours' stations.
const PHASE_BOUNDS = FLIGHT_PHASES.map((info, i) => ({
  id: info.id,
  from: i === 0 ? 0 : (FLIGHT_PHASES[i - 1].station + info.station) / 2,
  to: i === FLIGHT_PHASES.length - 1 ? 1 : (info.station + FLIGHT_PHASES[i + 1].station) / 2,
}));
const PHASE_PATHS = Object.fromEntries(PHASE_BOUNDS.map((b) => [b.id, profilePath(b.from, b.to)]));

/** Pitch of the airplane on the chart, in degrees (nose up negative, SVG style). */
const chartPitch = (x: number) => {
  const dx = 0.002;
  const dy = chartY(profileAltitude(x + dx)) - chartY(profileAltitude(x - dx));
  return (Math.atan2(dy, chartX(x + dx) - chartX(x - dx)) * 180) / Math.PI;
};

const formatAltitude = (feet: number) =>
  feet <= 0
    ? "GND"
    : feet >= 18000
      ? `FL${String(Math.round(feet / 100)).padStart(3, "0")}`
      : `${feet.toLocaleString("es-AR")} ft`;

const easeInOut = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);

/** Airplane position along the profile, gliding to each newly selected station. */
function useAnimatedStation(target: number) {
  const [station, setStation] = useState(target);
  const stationRef = useRef(target);

  useEffect(() => {
    const from = stationRef.current;
    if (from === target) return;
    const duration = 400 + 2600 * Math.abs(target - from);
    const start = performance.now();
    let frame = requestAnimationFrame(function tick(now) {
      const t = Math.min(1, (now - start) / duration);
      stationRef.current = from + (target - from) * easeInOut(t);
      setStation(stationRef.current);
      if (t < 1) frame = requestAnimationFrame(tick);
    });
    return () => cancelAnimationFrame(frame);
  }, [target]);

  return station;
}

function Airplane({ station }: { station: number }) {
  return (
    <g
      transform={`translate(${chartX(station)} ${chartY(profileAltitude(station)) - 4}) rotate(${chartPitch(station)})`}
      className="fill-sim-text-strong"
    >
      {/* Fuselage, vertical fin, horizontal stabiliser and wing, nose to the right */}
      <path d="M -13 -1.6 L 9 -1.6 Q 13 -1.6 14.5 0.4 Q 13 2.2 9 2.2 L -11 2.2 Z" />
      <path d="M -13 -1.6 L -15.5 -8 L -12 -8 L -7.5 -1.6 Z" />
      <path d="M -12 0 L -16 1.8 L -10 1.8 Z" />
      <path d="M -1 0.6 L -6 5 L -3 5 L 4 0.6 Z" className="fill-sim-text-muted" />
    </g>
  );
}

function FlightProfileChart() {
  const { phase, setPhase } = useFlightPhase();
  const activeInfo = FLIGHT_PHASES.find((info) => info.id === phase)!;
  const station = useAnimatedStation(activeInfo.station);
  const svgRef = useRef<SVGSVGElement>(null);

  const selectAt = (event: MouseEvent<SVGRectElement>) => {
    const svg = svgRef.current;
    const matrix = svg?.getScreenCTM();
    if (!svg || !matrix) return;
    const point = new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix.inverse());
    setPhase(nearestFlightPhase((point.x - PLOT_LEFT) / (PLOT_RIGHT - PLOT_LEFT)));
  };

  return (
    <div className="relative">
      <svg
        ref={svgRef}
        viewBox={`0 0 ${W} ${H}`}
        className="block h-auto w-full"
        role="img"
        aria-label={`Perfil de vuelo, avión en ${activeInfo.label}`}
      >
        {/* Cruise altitude reference and ground */}
        <line x1={PLOT_LEFT} x2={PLOT_RIGHT} y1={CRUISE_Y} y2={CRUISE_Y} className="stroke-sim-border" strokeDasharray="3 4" />
        <text x={PLOT_LEFT} y={CRUISE_Y - 5} className="fill-sim-text-label text-[8px]">
          {formatAltitude(CRUISE_ALTITUDE_FT)}
        </text>
        <line x1={PLOT_LEFT - 8} x2={PLOT_RIGHT + 8} y1={GROUND_Y} y2={GROUND_Y} className="stroke-sim-text-label" strokeWidth={1.5} />

        {/* Phase boundaries */}
        {PHASE_BOUNDS.slice(1).map((b) => (
          <line key={b.id} x1={chartX(b.from)} x2={chartX(b.from)} y1={CRUISE_Y - 12} y2={GROUND_Y} className="stroke-sim-grid" />
        ))}

        <path d={FULL_PROFILE} fill="none" className="stroke-sim-line-isolated" strokeWidth={1.5} />
        <path d={PHASE_PATHS[phase]} fill="none" className="stroke-sim-accent" strokeWidth={2.5} strokeLinecap="round" />

        {FLIGHT_PHASES.map((info) => (
          <circle
            key={info.id}
            cx={chartX(info.station)}
            cy={chartY(profileAltitude(info.station))}
            r={2.2}
            className={info.id === phase ? "fill-sim-accent" : "fill-sim-text-label"}
          />
        ))}

        <Airplane station={station} />

        {/* Clicking anywhere on the profile picks the nearest phase */}
        <rect
          x={PLOT_LEFT}
          y={CRUISE_Y - 14}
          width={PLOT_RIGHT - PLOT_LEFT}
          height={GROUND_Y - CRUISE_Y + 20}
          fill="transparent"
          className="cursor-pointer"
          onClick={selectAt}
        />
      </svg>

      {/* Phase labels under their stations */}
      <div className="relative h-5">
        {FLIGHT_PHASES.map((info) => {
          const isActive = info.id === phase;
          return (
            <button
              key={info.id}
              type="button"
              onClick={() => setPhase(info.id)}
              aria-pressed={isActive}
              title={info.description}
              style={{ left: `${(chartX(info.station) / W) * 100}%` }}
              className={`absolute top-0 -translate-x-1/2 cursor-pointer whitespace-nowrap px-0.5 text-[7px] tracking-[0.08em] transition-colors hover:text-sim-text-strong ${
                isActive ? "text-sim-accent" : "text-sim-text-label"
              }`}
            >
              {info.shortLabel}
            </button>
          );
        })}
      </div>

      <p className="mt-1 text-[8px] text-sim-text-muted">
        {activeInfo.description} · {formatAltitude(profileAltitudeFt(station))}
      </p>
    </div>
  );
}

function StatusChip({ children, on }: { children: React.ReactNode; on: boolean }) {
  return (
    <span
      className={`border px-1.5 py-0.5 text-[7px] tracking-[0.12em] ${
        on ? "border-sim-cyan/50 text-sim-cyan" : "border-sim-border text-sim-text-muted"
      }`}
    >
      {children}
    </span>
  );
}

/** Flight phase selector with the flight profile, in a drawer sliding in from the left. */
export function FlightProfileDrawer() {
  const [open, setOpen] = useState(false);
  const { info, step } = useFlightPhase();

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open]);

  return (
    <div
      className={`absolute top-10 left-0 z-50 flex items-start transition-transform duration-300 ease-out ${
        open ? "translate-x-0" : "-translate-x-[calc(100%-1.5rem)]"
      }`}
    >
      <section
        id="flight-profile-drawer"
        aria-label="Fase de vuelo"
        inert={!open}
        className="w-[min(46rem,calc(100vw-2.5rem))] border border-l-0 border-sim-border bg-sim-surface p-3 shadow-[0_10px_30px_rgba(0,0,0,0.6)]"
      >
        <div className="mb-2 flex flex-wrap items-center gap-3">
          <span className="text-[8px] tracking-[0.14em] text-sim-text-secondary">FLIGHT PHASE</span>
          <div className="flex items-center border border-sim-border">
            <button
              type="button"
              onClick={() => step(-1)}
              aria-label="Fase anterior"
              className="h-6 w-6 cursor-pointer text-sim-text-muted hover:bg-sim-bg hover:text-sim-text-strong"
            >
              ◀
            </button>
            <strong className="min-w-20 border-x border-sim-border text-center text-[10px] tracking-[0.12em] text-sim-text-strong">
              {info.label}
            </strong>
            <button
              type="button"
              onClick={() => step(1)}
              aria-label="Fase siguiente"
              className="h-6 w-6 cursor-pointer text-sim-text-muted hover:bg-sim-bg hover:text-sim-text-strong"
            >
              ▶
            </button>
          </div>
          <StatusChip on={!info.onGround}>{info.onGround ? "GND" : "AIR"}</StatusChip>
          <StatusChip on={info.flapsExtended}>FLAPS {info.flapsExtended ? "EXT" : "UP"}</StatusChip>
          <button
            type="button"
            onClick={() => setOpen(false)}
            aria-label="Cerrar fase de vuelo"
            className="ml-auto h-6 w-6 cursor-pointer text-sim-text-muted hover:text-sim-text-strong"
          >
            ✕
          </button>
        </div>
        <FlightProfileChart />
      </section>

      {/* Tab that stays visible on the left edge when the drawer is closed */}
      <button
        type="button"
        onClick={() => setOpen((current) => !current)}
        aria-expanded={open}
        aria-controls="flight-profile-drawer"
        title={open ? "Cerrar fase de vuelo" : "Abrir fase de vuelo"}
        className="mt-3 flex w-6 cursor-pointer flex-col items-center gap-2 border border-l-0 border-sim-border bg-sim-surface py-2.5 text-[7px] tracking-[0.14em] text-sim-text-muted shadow-lg hover:text-sim-text-strong"
      >
        <span className="text-sim-accent">✈</span>
        <span className="[writing-mode:vertical-rl] rotate-180">FLIGHT PHASE</span>
        <span className="[writing-mode:vertical-rl] rotate-180 text-sim-accent">{info.shortLabel}</span>
      </button>
    </div>
  );
}
