"use client";

/**
 * PRESS layer: cabin pressurization. The outflow valve on the aft fuselage
 * skin, the positive and negative pressure relief valves (aft on the 737, under
 * the nose in the TP6 redesign), the cabin pressure controllers and alarm
 * sensors in the E/E bay, the aural warning on the flight deck and the
 * passenger oxygen masks. Clicking a controller, the outflow valve, its
 * automatic motor or the leak shortcut injects that fault.
 */

import { getTemperatureColor } from "../simulation/pneumatic/types";
import {
  NEGATIVE_RELIEF_PSI,
  RELIEF_CRACK_PSI,
  RELIEF_FULL_PSI,
  type ControllerId,
  type LeakSize,
} from "../simulation/pressurization/pressurization";
import { usePressurization } from "../simulation/pressurization/pressurization-context";
import { AMBER, controlProps, RED, TinyLabel, type P } from "./plan-view-glyphs";
import { AFT_PRESSURE_BULKHEAD_Y, stationToY } from "./lower-lobe-layer";
import { CABIN_AIR_TEMP } from "./pack-mockup-layer";

const CABIN_AIR = getTemperatureColor(CABIN_AIR_TEMP);
const GREEN = "#22c55e";

// 737 (FCOM 2.40 schematic): on the right aft lower lobe, at the aft right door
// and just forward of the aft pressure bulkhead. From the belly up the side
// (so outboard in plan view): a positive pressure relief valve, the outflow
// valve and the other positive pressure relief valve. The negative pressure
// relief door sits on its own a little forward of the door, higher up.
const OUTFLOW_VALVE: P = [392, AFT_PRESSURE_BULKHEAD_Y - 2.7];
const RELIEF_VALVE_DX = 2.9;
const ORIGINAL_RELIEFS: P[] = [
  [OUTFLOW_VALVE[0] + RELIEF_VALVE_DX, OUTFLOW_VALVE[1]],
  [OUTFLOW_VALVE[0] - RELIEF_VALVE_DX, OUTFLOW_VALVE[1]],
];
const ORIGINAL_NEGATIVE_RELIEF: P = [394.5, AFT_PRESSURE_BULKHEAD_Y - 12.5];

// TP6 redesign (2.2 schematic and CAD): the two relief valves and the negative
// relief under the nose, at 4,0, 4,5 and 5,6 m from the nose tip.
const metersFromNose = (m: number) => stationToY(130 + m / 0.0254);
const REDESIGN_RELIEFS: P[] = [
  [380, metersFromNose(4.0)],
  [380, metersFromNose(4.5)],
];
const REDESIGN_NEGATIVE_RELIEF: P = [380, metersFromNose(5.6)];

// E/E bay: both controllers (5) and the alarm sensors (8)
const EE_BAY_Y = stationToY(337);
const CONTROLLERS: Record<ControllerId, P> = { 1: [368.5, EE_BAY_Y - 1.6], 2: [368.5, EE_BAY_Y + 1.6] };
const ALARM_SENSORS: P = [374.2, EE_BAY_Y];
// Flight deck: the aural warning
const AURAL: P = [372, 62];
// Leak shortcut on the aft left entry door (L2)
const LEAK_AT: P = [359.2, 440];
const NEXT_LEAK: Record<LeakSize, LeakSize> = { none: "small", small: "large", large: "none" };
const LEAK_TEXT: Record<LeakSize, string> = {
  none: "sin fuga",
  small: "FUGA CHICA (sello de la puerta)",
  large: "FUGA GRANDE (ventana)",
};
// Passenger oxygen masks along both cabin walls
const MASKS: P[] = [160, 230, 330, 400].flatMap((y): P[] => [
  [364, y],
  [396, y],
]);

const percent = (x: number) => `${Math.round(x * 100)} %`;
const kgs = (x: number) => `${x.toFixed(2).replace(".", ",")} kg/s`;

/** Pulse while a valve is relieving. */
function Pulse() {
  return <animate attributeName="opacity" values="1;0.35;1" dur="0.8s" repeatCount="indefinite" />;
}

function OutflowValve() {
  const { state, indications, dispatch } = usePressurization();
  const { outflowPosition: position, flows } = indications;
  const flowing = flows.outflow > 0.005;
  const motor = state.autoMotorFailed;
  const controller = indications.controllerInControl;
  const driver = state.outflowJammed
    ? "TRABADA"
    : indications.outflowAutoClosing
      ? "cerrándose por los presostatos (cabina sobre 14 500 ft)"
      : state.mode === "MAN"
        ? "motor manual (MAN)"
        : controller
          ? `controlador ${controller} (${state.mode})`
          : "sin control automático";
  return (
    <g>
      <g
        transform={`translate(${OUTFLOW_VALVE[0]} ${OUTFLOW_VALVE[1]})`}
        {...controlProps("Outflow valve: trabar o destrabar", () => dispatch({ type: "setOutflowJammed", jammed: !state.outflowJammed }))}
      >
        <title>{`Outflow valve · ${position === 0 ? "CERRADA" : `ABIERTA ${percent(position)}`} · ${driver}
Caudal de salida: ${kgs(Math.max(0, flows.outflow))}
(Clic para ${state.outflowJammed ? "destrabarla" : "trabarla: falla"})`}</title>
        <rect x="-1.9" y="-1.9" width="3.8" height="3.8" fill="transparent" />
        <rect
          x="-1.5"
          y="-1.5"
          width="3"
          height="3"
          rx="0.6"
          className={`fill-sim-surface transition-colors group-hover:stroke-sim-accent ${state.outflowJammed ? "" : "stroke-white"}`}
          stroke={state.outflowJammed ? AMBER : undefined}
          strokeWidth="0.45"
        />
        {flowing && (
          <rect x="-0.95" y="-0.95" width="1.9" height="1.9" rx="0.3" fill="none" stroke={CABIN_AIR} strokeWidth="0.3" />
        )}
        {/* Door hinged on its forward edge, swinging outboard as it opens */}
        <line
          x1="0"
          y1="-1.1"
          x2="0"
          y2="1.1"
          className={position > 0 ? "stroke-white" : "stroke-zinc-400"}
          strokeWidth="0.45"
          strokeLinecap="round"
          transform={`rotate(${-35 * position} 0 -1.1)`}
        />
      </g>
      {/* Automatic (AUTO/ALTN) and manual DC motors on the valve */}
      <g
        transform={`translate(${OUTFLOW_VALVE[0] - 1} ${OUTFLOW_VALVE[1] - 2.6})`}
        {...controlProps("Motor automático de la outflow: fallar o reparar", () =>
          dispatch({ type: "setAutoMotorFailed", failed: !motor }),
        )}
      >
        <title>{`Motor automático de la outflow (AUTO y ALTN) · ${motor ? "FALLADO" : "operativo"}
(Clic para ${motor ? "repararlo" : "fallarlo"})`}</title>
        <circle
          r="0.75"
          className="fill-sim-surface transition-colors group-hover:stroke-sim-accent"
          stroke={motor ? AMBER : "#e4e4e7"}
          strokeWidth="0.2"
        />
        <TinyLabel x={0} y={0.05} className={motor ? "fill-amber-400" : "fill-zinc-300"}>
          A
        </TinyLabel>
      </g>
      <g transform={`translate(${OUTFLOW_VALVE[0] + 1} ${OUTFLOW_VALVE[1] - 2.6})`}>
        <title>Motor manual de la outflow (MAN), alimentado de la barra de reserva de CC</title>
        <circle r="0.75" className="fill-sim-surface" stroke="#e4e4e7" strokeWidth="0.2" />
        <TinyLabel x={0} y={0.05} className="fill-zinc-300">
          M
        </TinyLabel>
      </g>
    </g>
  );
}

/** Positive pressure relief valve: slot with its poppet, which lifts and pulses while relieving. */
function PressureReliefValve({ at, title }: { at: P; title: string }) {
  const { indications } = usePressurization();
  const opening = indications.reliefOpening;
  const psi = (x: number) => x.toFixed(2).replace(".", ",");
  return (
    <g transform={`translate(${at[0]} ${at[1]})`}>
      <title>{`${title} · ${opening > 0 ? `ALIVIANDO ${percent(opening)} · ${kgs(indications.flows.relief / 2)}` : "CERRADA"}
Abre con ${psi(RELIEF_CRACK_PSI)} psi y queda abierta del todo con ${psi(RELIEF_FULL_PSI)} psi de presión diferencial`}</title>
      <rect x="-0.65" y="-1.3" width="1.3" height="2.6" rx="0.65" className="fill-sim-surface stroke-white" strokeWidth="0.4" />
      <circle
        r={0.32 + 0.2 * opening}
        fill={opening > 0 ? CABIN_AIR : "none"}
        stroke={opening > 0 ? CABIN_AIR : "#a1a1aa"}
        strokeWidth="0.24"
      >
        {opening > 0 && <Pulse />}
      </circle>
    </g>
  );
}

/**
 * Negative pressure relief valve: a plain skin door the outside air pushes
 * inward when it exceeds cabin pressure.
 */
function NegativeReliefValve({ at }: { at: P }) {
  const { indications } = usePressurization();
  const open = indications.negativeReliefOpening > 0;
  return (
    <g transform={`translate(${at[0]} ${at[1]})`}>
      <title>{`Válvula de alivio de presión negativa · ${open ? `ABIERTA, entra aire de afuera (${kgs(-indications.flows.negativeRelief)})` : "CERRADA"}
Compuerta que se empuja hacia adentro si la presión exterior supera a la de cabina en ${NEGATIVE_RELIEF_PSI.toFixed(1).replace(".", ",")} psi`}</title>
      <rect x="-1" y="-1.3" width="2" height="2.6" rx="0.3" className="fill-sim-surface stroke-white" strokeWidth="0.4" />
      {/* Chevron pointing inboard: the way the door swings and air comes in */}
      <path
        d="M 0.2 -0.5 L -0.25 0 L 0.2 0.5"
        fill="none"
        stroke={open ? CABIN_AIR : "#a1a1aa"}
        strokeWidth="0.24"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        {open && <Pulse />}
      </path>
    </g>
  );
}

function Controllers() {
  const { state, indications, dispatch } = usePressurization();
  return (
    <g>
      {([1, 2] as const).map((id) => {
        const failed = state.controllerFailed[id];
        const inControl = indications.controllerInControl === id;
        const role = id === state.primaryController ? "AUTO en este vuelo" : "ALTN en este vuelo";
        const [x, y] = CONTROLLERS[id];
        return (
          <g
            key={id}
            transform={`translate(${x} ${y})`}
            {...controlProps(`Controlador de presión de cabina ${id}: fallar o reparar`, () =>
              dispatch({ type: "setControllerFailed", controller: id, failed: !failed }),
            )}
          >
            <title>{`Controlador de presión de cabina ${id} · ${role} · ${
              failed ? "FALLADO" : inControl ? "CONTROLANDO la outflow" : "en reserva"
            }
(Clic para ${failed ? "repararlo" : "fallarlo"})`}</title>
            <rect
              x="-1.9"
              y="-1.25"
              width="3.8"
              height="2.5"
              rx="0.3"
              className="fill-sim-surface transition-colors group-hover:stroke-sim-accent"
              stroke={failed ? AMBER : inControl ? GREEN : "#a1a1aa"}
              strokeWidth="0.3"
            />
            <TinyLabel x={0} y={0.05} className={failed ? "fill-amber-400" : inControl ? "fill-green-400" : "fill-zinc-300"}>
              {`CPC ${id}`}
            </TinyLabel>
          </g>
        );
      })}
    </g>
  );
}

function AlarmSensors() {
  const { state } = usePressurization();
  const redesign = state.design === "redesign";
  return (
    <g transform={`translate(${ALARM_SENSORS[0]} ${ALARM_SENSORS[1]})`}>
      <title>{`Sensores de alarma, independientes de los controladores: ${
        redesign
          ? "presostatos de altitud de cabina, de presión diferencial y de oxígeno, y transductor de presión de cabina (CABIN RATE)"
          : "presostatos de altitud de cabina y de oxígeno"
      }`}</title>
      {(redesign ? [-1.2, -0.4, 0.4, 1.2] : [-0.4, 0.4]).map((dy) => (
        <circle key={dy} cy={dy} r="0.3" className="fill-sim-surface stroke-zinc-300" strokeWidth="0.15" />
      ))}
    </g>
  );
}

/** Cabin altitude aural warning: intermittent horn on the 737, voice in the redesign. */
function AuralWarning() {
  const { state, indications } = usePressurization();
  const voiceDesign = state.design === "redesign";
  const sounding = indications.aural !== null;
  const color = sounding ? RED : "#a1a1aa";
  return (
    <g transform={`translate(${AURAL[0]} ${AURAL[1]})`}>
      <title>{`${voiceDesign ? "Aviso por voz «CABIN ALTITUDE»" : "Bocina intermitente de altitud de cabina"} · cabina de vuelo · ${
        sounding
          ? "SONANDO (se silencia con ALT HORN CUTOUT)"
          : indications.cabinAltitudeLight
            ? "silenciado con ALT HORN CUTOUT"
            : "en silencio"
      }`}</title>
      <path
        d="M -0.9 -0.45 L -0.3 -0.45 L 0.5 -1 L 0.5 1 L -0.3 0.45 L -0.9 0.45 Z"
        className="fill-sim-surface"
        stroke={color}
        strokeWidth="0.24"
        strokeLinejoin="round"
      >
        {sounding && !voiceDesign && <animate attributeName="opacity" values="1;1;0.2;0.2" dur="0.5s" repeatCount="indefinite" />}
      </path>
      {sounding &&
        [1, 1.7].map((r) => (
          <path
            key={r}
            d={`M ${0.6 + r * 0.5} -${r * 0.6} Q ${0.9 + r} 0 ${0.6 + r * 0.5} ${r * 0.6}`}
            fill="none"
            stroke={RED}
            strokeWidth="0.22"
            strokeLinecap="round"
          >
            <animate attributeName="opacity" values="1;0.15;1" dur="0.6s" repeatCount="indefinite" />
          </path>
        ))}
      {sounding && voiceDesign && (
        <g transform="translate(3 -0.1)">
          <rect x="0" y="-0.9" width="10.6" height="1.8" rx="0.4" className="fill-sim-surface" stroke={RED} strokeWidth="0.2" />
          <text
            x="5.3"
            y="0.05"
            textAnchor="middle"
            dominantBaseline="middle"
            fontSize="1.05"
            fontWeight="bold"
            fill="#fca5a5"
            className="font-sim-sans tracking-wide"
          >
            «CABIN ALTITUDE»
          </text>
        </g>
      )}
    </g>
  );
}

function OxygenMasks() {
  const { indications } = usePressurization();
  if (!indications.passOxyLight) return null;
  return (
    <g>
      <title>Máscaras de oxígeno de los pasajeros desplegadas (PASS OXY ON)</title>
      {MASKS.map(([x, y]) => (
        <g key={`${x}-${y}`} transform={`translate(${x} ${y})`}>
          <line x1="0" y1="-1.4" x2="0" y2="-0.5" stroke={AMBER} strokeWidth="0.15" />
          <path d="M -0.55 -0.5 L 0.55 -0.5 L 0.35 0.45 L -0.35 0.45 Z" fill="#facc15" stroke={AMBER} strokeWidth="0.12" />
        </g>
      ))}
    </g>
  );
}

/** Shortcut to inject a cabin leak, like the fire layer's flames: not a component. */
function LeakShortcut() {
  const { state, dispatch } = usePressurization();
  const leak = state.leak;
  const color = leak === "large" ? RED : leak === "small" ? AMBER : "#71717a";
  return (
    <g
      transform={`translate(${LEAK_AT[0]} ${LEAK_AT[1]})`}
      {...controlProps("Fuga de presión en la puerta trasera izquierda: cambiar", () =>
        dispatch({ type: "setLeak", leak: NEXT_LEAK[leak] }),
      )}
    >
      <title>{`Fuga de presión de cabina (atajo para inyectar la falla) · ${LEAK_TEXT[leak]}
(Clic para pasar a: ${LEAK_TEXT[NEXT_LEAK[leak]]})`}</title>
      <rect x="-1.4" y="-1.8" width="2.8" height="3.6" fill="transparent" />
      <path
        d="M 0 -1.5 L 0.5 -0.6 L -0.3 0 L 0.4 0.7 L -0.1 1.5"
        fill="none"
        stroke={color}
        strokeWidth={leak === "large" ? 0.4 : 0.28}
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeDasharray={leak === "none" ? "0.4 0.35" : undefined}
        className="transition-colors group-hover:stroke-sim-accent"
      />
      {leak !== "none" && (
        <path d="M 0.9 -0.5 Q 1.4 0 0.9 0.5" fill="none" stroke={CABIN_AIR} strokeWidth="0.2" strokeLinecap="round">
          <Pulse />
        </path>
      )}
    </g>
  );
}

export function PressurizationLayer() {
  const { state } = usePressurization();
  const redesign = state.design === "redesign";
  const reliefs = redesign ? REDESIGN_RELIEFS : ORIGINAL_RELIEFS;
  return (
    <g>
      <NegativeReliefValve at={redesign ? REDESIGN_NEGATIVE_RELIEF : ORIGINAL_NEGATIVE_RELIEF} />
      <PressureReliefValve at={reliefs[0]} title={`Válvula de alivio de presión positiva ${redesign ? "delantera" : "superior"}`} />
      <OutflowValve />
      <PressureReliefValve at={reliefs[1]} title={`Válvula de alivio de presión positiva ${redesign ? "trasera" : "inferior"}`} />
      <Controllers />
      <AlarmSensors />
      <OxygenMasks />
      <LeakShortcut />
      <AuralWarning />
    </g>
  );
}
