// Presurización de cabina (FCOM 2.40 para el 737 de serie; TP6 de Sistemas y
// equipos de aeronaves, UNLP 2026, para el rediseño). Reducer puro: el avión
// sube y baja según la fase de vuelo, los controladores siguen el programa de
// cabina moviendo la válvula de descarga, y la presión de cabina sale del
// balance de masa entre los packs, la outflow, las fugas y las válvulas de
// alivio (cabin-air.ts). Las alarmas se calculan en pressurizationIndications.

import type { FlightPhase } from "../flight/flight-phase";
import { CRUISE_ALTITUDE_FT, flightPhaseInfo } from "../flight/flight-phase";
import {
  cabinRateFpm,
  flowPerArea,
  isaAltitudeFt,
  isaPressurePa,
  orificeOutflow,
  PA_PER_KG,
  PSI_PA,
  stepCabinPressure,
} from "./cabin-air";
import { stepOutflowValve, type OutflowSwitch, type PressurizationMode } from "./outflow-valve";

export type { OutflowSwitch, PressurizationMode } from "./outflow-valve";

// ---------------------------------------------------------------------------
// Diseños: el 737 de serie y el rediseño del TP6

export type PressurizationDesign = "original" | "redesign";

interface DesignConfig {
  /** Presión diferencial máxima de crucero [psi] según FLT ALT. */
  maxDiffPsi: (fltAltFt: number) => number;
  /** AUTO FAIL también por ΔP, tasa o altitud de cabina excesivas (737). */
  autoFailOnLimits: boolean;
  /** Precauciones DIFF PRESS y CABIN RATE, con sensores propios (TP6). */
  ownCautions: boolean;
  /** Inhibición de precauciones en despegue y aterrizaje (TP6). */
  inhibitByPhase: boolean;
  /** Presostatos de la outflow que la cierran sobre esta altitud de cabina (TP6). */
  outflowAutoCloseFt: number | null;
  /** Aviso sonoro de altitud de cabina: bocina intermitente o voz. */
  aural: "horn" | "voice";
}

export const DESIGNS: Record<PressurizationDesign, DesignConfig> = {
  // FCOM 2.40.5: 7,45 psi hasta FL280, 7,80 hasta FL370 y 8,35 por encima
  original: {
    maxDiffPsi: (fltAltFt) => (fltAltFt <= 28000 ? 7.45 : fltAltFt <= 37000 ? 7.8 : 8.35),
    autoFailOnLimits: true,
    ownCautions: false,
    inhibitByPhase: false,
    outflowAutoCloseFt: null,
    aural: "horn",
  },
  // TP6 2.1: un único límite, el que deja la cabina a 8 000 ft en FL410
  redesign: {
    maxDiffPsi: () => 8.32,
    autoFailOnLimits: false,
    ownCautions: true,
    inhibitByPhase: true,
    outflowAutoCloseFt: 14500,
    aural: "voice",
  },
};

// ---------------------------------------------------------------------------
// Valores de diseño (TP6, tabla de presiones y sección 2.4)

/** Alarma por presión diferencial excesiva [psi] (DIFF PRESS del TP6; AUTO FAIL del 737). */
export const DIFF_PRESS_ALERT_PSI = 8.75;
/** Las válvulas de alivio empiezan a abrir y quedan abiertas del todo [psi]. */
export const RELIEF_CRACK_PSI = 8.95;
export const RELIEF_FULL_PSI = 9.1;
/** Área efectiva de cada válvula de alivio positivo [m²] (2.4: 107 cm²). */
const RELIEF_AREA_M2 = 107e-4;
/** La válvula de alivio negativo abre con esta presión exterior sobre la de cabina [psi]. */
export const NEGATIVE_RELIEF_PSI = 1.0;
/** Área efectiva de la válvula de alivio negativo [m²] (2.4: 151 cm²). */
const NEGATIVE_RELIEF_AREA_M2 = 151e-4;
/** Área efectiva de la outflow abierta del todo [m²] (2.4: 833 cm²). */
export const OUTFLOW_AREA_M2 = 833e-4;
/** Presión de prepresurización y de aterrizaje [psi]. */
const GROUND_DIFF_PSI = 0.1;

/** Caudal de cada pack [kg/s]: dos en NORMAL superan el mínimo de 0,81 kg/s de FAR 25.831, uno en HIGH lo da solo. */
export const PACK_FLOW_KG_S = { NORMAL: 0.5, HIGH: 0.81 } as const;

/**
 * Fugas de la cabina [m² de área efectiva]: la estructural es el 10 % del
 * caudal de vuelo con la ΔP máxima en FL410 (2.4). Las otras son fallas.
 */
const STRUCTURAL_LEAK_M2 = (() => {
  const outside = isaPressurePa(41000);
  return (0.1 * 0.81) / flowPerArea(outside + 57.4e3, outside);
})();
export type LeakSize = "none" | "small" | "large";
export const LEAK_AREA_M2: Record<LeakSize, number> = { none: 0, small: 60e-4, large: 0.1 };

/** Límites del programa de cabina [ft/min]. */
const CABIN_CLIMB_LIMIT_FPM = 500;
const CABIN_DESCENT_LIMIT_FPM = 300;

/** Alarmas por altitud de cabina [ft]. */
export const CABIN_ALTITUDE_WARNING_FT = 10000;
export const PASS_OXY_FT = 14000;
const ORIGINAL_AUTO_FAIL_CABIN_FT = 15800;
const ORIGINAL_AUTO_FAIL_RATE_FPM = 2000;
/** CABIN RATE: la cabina sube a más de esta tasa durante este tiempo. */
export const CABIN_RATE_ALERT_FPM = 1000;
const CABIN_RATE_ALERT_S = 10;

/** Ventanas de inhibición del TP6. */
const TAKEOFF_INHIBIT_FT = 1500;
const TAKEOFF_INHIBIT_S = 120;
const LANDING_INHIBIT_FT = 800;

/** Recorrido completo de la outflow con el motor automático [s]. */
const AUTO_FULL_TRAVEL_S = 5;
/** Paso máximo de la integración [s de simulación]. */
const MAX_STEP_S = 0.5;
/** Constante de tiempo del filtro de la tasa de cabina [s]. */
const RATE_FILTER_S = 2;

// ---------------------------------------------------------------------------
// Vuelo: el avión recorre la altitud de cada fase

/** Elevación de los aeropuertos de salida y de llegada [ft] (hipótesis del TP6). */
export const FIELD_ELEVATION_FT = 0;
/** El descenso termina en el punto de aproximación [ft]. */
const DESCENT_FLOOR_FT = 4000;
const CLIMB_RATE_FPM = 1800;
const DESCENT_RATE_FPM = 1500;
const APPROACH_RATE_FPM = 800;
const CRUISE_CHANGE_RATE_FPM = 1000;

function aircraftTarget(phase: FlightPhase, altFt: number, cruiseAltFt: number): { altFt: number; rateFpm: number } {
  switch (phase) {
    case "CLIMB":
      return { altFt: cruiseAltFt, rateFpm: altFt < cruiseAltFt ? CLIMB_RATE_FPM : CRUISE_CHANGE_RATE_FPM };
    case "CRUISE":
      return { altFt: cruiseAltFt, rateFpm: altFt < cruiseAltFt - 2000 ? CLIMB_RATE_FPM : CRUISE_CHANGE_RATE_FPM };
    case "DESCENT":
      return { altFt: Math.min(altFt, DESCENT_FLOOR_FT), rateFpm: DESCENT_RATE_FPM };
    case "APPROACH":
      return { altFt: FIELD_ELEVATION_FT, rateFpm: APPROACH_RATE_FPM };
    default:
      return { altFt: FIELD_ELEVATION_FT, rateFpm: DESCENT_RATE_FPM };
  }
}

// ---------------------------------------------------------------------------
// Estado

export type ControllerId = 1 | 2;
export type PressurizationCautionId = "auto-fail" | "off-sched" | "diff-press" | "cabin-rate";

export interface PressurizationState {
  design: PressurizationDesign;
  // Avión
  phase: FlightPhase;
  aircraftAltFt: number;
  /** Altitud de crucero real del avión, aparte de FLT ALT (que puede cargarse mal). */
  cruiseAltFt: number;
  /** Segundos desde el despegue, o null en tierra. */
  sinceLiftoffS: number | null;
  /** El avión llegó a FLT ALT en este vuelo. */
  reachedFltAlt: boolean;
  /** Descendió antes de llegar a FLT ALT: la cabina vuelve a la elevación de despegue. */
  offSchedule: boolean;
  /** Altitudes del avión y de la cabina programada al iniciar el descenso. */
  descentFrom: { aircraftFt: number; cabinFt: number } | null;
  // Panel de presurización
  mode: PressurizationMode;
  outflowSwitch: OutflowSwitch;
  fltAltFt: number;
  landAltFt: number;
  // Equipos
  /** 0 cerrada, 1 abierta del todo. */
  outflowPosition: number;
  /** Controlador de AUTO; alternan en cada vuelo. */
  primaryController: ControllerId;
  // Fallas
  controllerFailed: Record<ControllerId, boolean>;
  autoMotorFailed: boolean;
  outflowJammed: boolean;
  leak: LeakSize;
  // Cabina
  cabinPa: number;
  /** Tasa de cabina filtrada [ft/min], positiva subiendo. */
  cabinRateFpm: number;
  /** Altitud de cabina que piden los controladores, con los límites de tasa; null con la válvula abierta en tierra. */
  scheduleCabinFt: number | null;
  /** Caudal de los packs del último paso [kg/s]. */
  inflowKgS: number;
  // Alarmas
  rateHighS: number;
  /** ALT HORN CUTOUT: silencia el aviso sonoro hasta que la cabina baja de 10 000 ft. */
  auralSilenced: boolean;
  masksDeployed: boolean;
  /** Precauciones que aparecieron durante una inhibición y se muestran al terminar. */
  latched: PressurizationCautionId[];
}

export const INITIAL_PRESSURIZATION_STATE: PressurizationState = {
  design: "original",
  phase: "GATE",
  aircraftAltFt: FIELD_ELEVATION_FT,
  cruiseAltFt: CRUISE_ALTITUDE_FT,
  sinceLiftoffS: null,
  reachedFltAlt: false,
  offSchedule: false,
  descentFrom: null,
  mode: "AUTO",
  outflowSwitch: "OFF",
  fltAltFt: CRUISE_ALTITUDE_FT,
  landAltFt: FIELD_ELEVATION_FT,
  outflowPosition: 1,
  primaryController: 1,
  controllerFailed: { 1: false, 2: false },
  autoMotorFailed: false,
  outflowJammed: false,
  leak: "none",
  cabinPa: isaPressurePa(FIELD_ELEVATION_FT),
  cabinRateFpm: 0,
  scheduleCabinFt: null,
  inflowKgS: 0,
  rateHighS: 0,
  auralSilenced: false,
  masksDeployed: false,
  latched: [],
};

export type PressurizationAction =
  | { type: "tick"; seconds: number; realSeconds: number; inflowKgS: number }
  | { type: "setDesign"; design: PressurizationDesign }
  | { type: "setPhase"; phase: FlightPhase }
  | { type: "setCruiseAlt"; altFt: number }
  | { type: "setMode"; mode: PressurizationMode }
  | { type: "setOutflowSwitch"; position: OutflowSwitch }
  | { type: "setFltAlt"; altFt: number }
  | { type: "setLandAlt"; altFt: number }
  | { type: "setControllerFailed"; controller: ControllerId; failed: boolean }
  | { type: "setAutoMotorFailed"; failed: boolean }
  | { type: "setOutflowJammed"; jammed: boolean }
  | { type: "setLeak"; leak: LeakSize }
  | { type: "silenceAural" }
  | { type: "acknowledgeLatched" }
  | { type: "resetMasks" };

// ---------------------------------------------------------------------------
// Derivados

const onGround = (phase: FlightPhase) => flightPhaseInfo(phase).onGround;
const otherController = (id: ControllerId): ControllerId => (id === 1 ? 2 : 1);
const diffPa = (state: PressurizationState) => state.cabinPa - isaPressurePa(state.aircraftAltFt);
export const cabinAltitudeFt = (state: PressurizationState) => isaAltitudeFt(state.cabinPa);
export const diffPressurePsi = (state: PressurizationState) => diffPa(state) / PSI_PA;

/** Altitud de cabina con `diffPsi` sobre la presión exterior a `altFt`. */
const cabinWithDiff = (altFt: number, diffPsi: number) => isaAltitudeFt(isaPressurePa(altFt) + diffPsi * PSI_PA);

/** Controlador que maneja la outflow, o null (MAN, o sin controlador o motor automático). */
export function controllerInControl(state: PressurizationState): ControllerId | null {
  if (state.mode === "MAN" || state.autoMotorFailed) return null;
  const primary = state.primaryController;
  const preferred = state.mode === "AUTO" ? primary : otherController(primary);
  if (!state.controllerFailed[preferred]) return preferred;
  if (state.mode === "AUTO" && !state.controllerFailed[otherController(primary)]) return otherController(primary);
  return null;
}

/** Ventana de inhibición de precauciones del TP6 en la que está el avión, o null. */
export function inhibitionWindow(state: PressurizationState): "takeoff" | "landing" | null {
  if (!DESIGNS[state.design].inhibitByPhase) return null;
  const { phase, aircraftAltFt, sinceLiftoffS } = state;
  const heightFt = aircraftAltFt - FIELD_ELEVATION_FT;
  if (phase === "TAKEOFF") return "takeoff";
  if (phase === "CLIMB" && sinceLiftoffS !== null && sinceLiftoffS < TAKEOFF_INHIBIT_S && heightFt < TAKEOFF_INHIBIT_FT)
    return "takeoff";
  if (phase === "LANDING" || (phase === "APPROACH" && heightFt < LANDING_INHIBIT_FT)) return "landing";
  return null;
}

/**
 * Altitud de cabina que pide el programa (TP6 2.3), sin límites de tasa, o
 * null cuando la válvula va abierta del todo (en tierra, potencia baja).
 */
export function scheduledCabinFt(state: PressurizationState): number | null {
  const { phase, aircraftAltFt, fltAltFt } = state;
  const config = DESIGNS[state.design];
  switch (phase) {
    case "GATE":
    case "TAXI_OUT":
    case "TAXI_IN":
      return null;
    case "TAKEOFF":
    case "LANDING":
      return cabinWithDiff(aircraftAltFt, GROUND_DIFF_PSI);
    default:
      break;
  }
  const takeoffCabin = cabinWithDiff(FIELD_ELEVATION_FT, GROUND_DIFF_PSI);
  if (state.descentFrom) {
    // Descenso (o retorno): proporcional al avión, hasta LAND ALT o hasta la elevación de despegue
    const destination = state.offSchedule ? FIELD_ELEVATION_FT : state.landAltFt;
    const destinationCabin = cabinWithDiff(destination, GROUND_DIFF_PSI);
    const span = state.descentFrom.aircraftFt - destination;
    const fraction = span > 0 ? Math.min(1, Math.max(0, (aircraftAltFt - destination) / span)) : 0;
    return destinationCabin + fraction * (state.descentFrom.cabinFt - destinationCabin);
  }
  // Ascenso y crucero: proporcional al avión hasta la cabina de crucero de FLT ALT
  const cruiseCabin = Math.max(takeoffCabin, cabinWithDiff(fltAltFt, config.maxDiffPsi(fltAltFt)));
  const span = fltAltFt - FIELD_ELEVATION_FT;
  const fraction = span > 0 ? Math.min(1, Math.max(0, (aircraftAltFt - FIELD_ELEVATION_FT) / span)) : 1;
  return takeoffCabin + fraction * (cruiseCabin - takeoffCabin);
}

/** Área abierta de las válvulas de alivio positivo [m²] con esta presión diferencial. */
const reliefArea = (dPa: number) =>
  2 * RELIEF_AREA_M2 * Math.min(1, Math.max(0, (dPa / PSI_PA - RELIEF_CRACK_PSI) / (RELIEF_FULL_PSI - RELIEF_CRACK_PSI)));
/** Área abierta del alivio negativo [m²]: abre del todo con 0,1 psi más que su apertura. */
const negativeReliefArea = (dPa: number) =>
  NEGATIVE_RELIEF_AREA_M2 * Math.min(1, Math.max(0, (-dPa / PSI_PA - NEGATIVE_RELIEF_PSI) / 0.1));

/** Caudal que sale por la outflow, las fugas y los alivios a la presión de cabina `cabinPa` [kg/s]. */
function cabinOutflow(state: PressurizationState, cabinPa: number, outsidePa: number, outflowPosition: number) {
  const d = cabinPa - outsidePa;
  const outflow = orificeOutflow(outflowPosition * OUTFLOW_AREA_M2, cabinPa, outsidePa);
  const leak = orificeOutflow(STRUCTURAL_LEAK_M2 + LEAK_AREA_M2[state.leak], cabinPa, outsidePa);
  const relief = orificeOutflow(reliefArea(d), cabinPa, outsidePa);
  const negativeRelief = orificeOutflow(negativeReliefArea(d), cabinPa, outsidePa);
  return { outflow, leak, relief, negativeRelief, total: outflow + leak + relief + negativeRelief };
}

// ---------------------------------------------------------------------------
// Paso de la simulación

const moveToward = (value: number, target: number, maxStep: number) =>
  target > value ? Math.min(target, value + maxStep) : Math.max(target, value - maxStep);

function step(state: PressurizationState, dt: number, realDt: number, inflowKgS: number): PressurizationState {
  const config = DESIGNS[state.design];
  const airborne = !onGround(state.phase);

  // Avión
  const target = aircraftTarget(state.phase, state.aircraftAltFt, state.cruiseAltFt);
  const aircraftAltFt = moveToward(state.aircraftAltFt, target.altFt, (target.rateFpm / 60) * dt);
  const sinceLiftoffS = state.sinceLiftoffS === null ? null : state.sinceLiftoffS + dt;
  const reachedFltAlt = state.reachedFltAlt || (airborne && aircraftAltFt >= state.fltAltFt - 500);
  const descending = airborne && (state.phase === "DESCENT" || state.phase === "APPROACH");
  // OFF SCHED DESCENT: hasta la toma de contacto, o hasta que el avión vuelva a subir a FLT ALT
  const offSchedule = airborne && !reachedFltAlt && (state.offSchedule || descending);
  let next: PressurizationState = { ...state, aircraftAltFt, sinceLiftoffS, reachedFltAlt, offSchedule, inflowKgS };
  if (descending && !state.descentFrom && state.scheduleCabinFt !== null)
    next.descentFrom = { aircraftFt: aircraftAltFt, cabinFt: state.scheduleCabinFt };
  if (!descending && state.descentFrom) next.descentFrom = null;

  // Programa de cabina, con los límites de tasa
  const cabinFt = isaAltitudeFt(state.cabinPa);
  const rawSchedule = scheduledCabinFt(next);
  const previousSchedule = state.scheduleCabinFt ?? cabinFt;
  const scheduleCabinFt =
    rawSchedule === null
      ? null
      : moveToward(
          previousSchedule,
          rawSchedule,
          ((rawSchedule > previousSchedule ? CABIN_CLIMB_LIMIT_FPM : CABIN_DESCENT_LIMIT_FPM) / 60) * dt,
        );
  next.scheduleCabinFt = scheduleCabinFt;

  // Válvula de descarga
  const outsidePa = isaPressurePa(aircraftAltFt);
  let outflowPosition = state.outflowPosition;
  const autoClose = config.outflowAutoCloseFt !== null && cabinFt > config.outflowAutoCloseFt;
  if (!state.outflowJammed) {
    if (autoClose) {
      // Presostatos de la propia válvula: la cierran en cualquier modo
      outflowPosition = moveToward(outflowPosition, 0, dt / AUTO_FULL_TRAVEL_S);
    } else if (state.mode === "MAN") {
      // Motor manual: sigue al interruptor en tiempo real, para que se pueda manejar con cualquier escala de tiempo
      outflowPosition = stepOutflowValve(outflowPosition, { mode: "MAN", switchPosition: state.outflowSwitch }, realDt);
    } else if (controllerInControl(state) !== null) {
      outflowPosition = moveToward(outflowPosition, commandedPosition(next, outsidePa, previousSchedule, dt), dt / AUTO_FULL_TRAVEL_S);
    }
  }
  next.outflowPosition = outflowPosition;

  // Presión de cabina
  const cabinPa = stepCabinPressure(
    state.cabinPa,
    outsidePa,
    inflowKgS,
    (p) => cabinOutflow(next, p, outsidePa, outflowPosition).total,
    dt,
  );
  const rawRate = cabinRateFpm(cabinPa, (cabinPa - state.cabinPa) / dt);
  const cabinRate = state.cabinRateFpm + (rawRate - state.cabinRateFpm) * Math.min(1, dt / RATE_FILTER_S);
  next = { ...next, cabinPa, cabinRateFpm: cabinRate };

  // Alarmas que guardan estado
  const newCabinFt = isaAltitudeFt(cabinPa);
  next.rateHighS = cabinRate > CABIN_RATE_ALERT_FPM ? state.rateHighS + dt : 0;
  next.masksDeployed = state.masksDeployed || newCabinFt > PASS_OXY_FT;
  if (newCabinFt <= CABIN_ALTITUDE_WARNING_FT) next.auralSilenced = false;
  if (inhibitionWindow(next) !== null) {
    const raw = rawCautions(next);
    const appeared = (Object.keys(raw) as PressurizationCautionId[]).filter((id) => raw[id] && !next.latched.includes(id));
    if (appeared.length) next.latched = [...next.latched, ...appeared];
  }
  return next;
}

/**
 * Posición que pide el controlador: la apertura con la que la salida iguala
 * la entrada menos lo que la cabina tiene que ganar para seguir el programa
 * (modelo invertido con una corrección proporcional del error).
 */
function commandedPosition(state: PressurizationState, outsidePa: number, previousScheduleFt: number, dt: number): number {
  if (state.scheduleCabinFt === null) return 1;
  const targetPa = isaPressurePa(state.scheduleCabinFt);
  const gain = Math.min(0.2, 0.5 / dt);
  const wantedDpdt = (targetPa - isaPressurePa(previousScheduleFt)) / dt + gain * (targetPa - state.cabinPa);
  const others = cabinOutflow(state, state.cabinPa, outsidePa, 0).total;
  const needed = state.inflowKgS - others - wantedDpdt / PA_PER_KG;
  const perArea = flowPerArea(state.cabinPa, outsidePa);
  if (perArea <= 0) return 1;
  return Math.min(1, Math.max(0, needed / (perArea * OUTFLOW_AREA_M2)));
}

export function pressurizationReducer(state: PressurizationState, action: PressurizationAction): PressurizationState {
  switch (action.type) {
    case "tick": {
      if (action.seconds <= 0) return state;
      const steps = Math.ceil(action.seconds / MAX_STEP_S);
      let next = state;
      for (let i = 0; i < steps; i++) next = step(next, action.seconds / steps, action.realSeconds / steps, action.inflowKgS);
      return next;
    }
    case "setDesign":
      return state.design === action.design ? state : { ...state, design: action.design, latched: [] };
    case "setPhase": {
      if (state.phase === action.phase) return state;
      const wasGround = onGround(state.phase);
      const isGround = onGround(action.phase);
      if (wasGround && !isGround) return { ...state, phase: action.phase, sinceLiftoffS: 0 };
      if (!wasGround && isGround)
        // Toma de contacto: termina el vuelo y el otro controlador toma el siguiente
        return {
          ...state,
          phase: action.phase,
          sinceLiftoffS: null,
          reachedFltAlt: false,
          offSchedule: false,
          descentFrom: null,
          primaryController: otherController(state.primaryController),
        };
      return { ...state, phase: action.phase };
    }
    case "setCruiseAlt":
      return { ...state, cruiseAltFt: Math.max(5000, Math.min(41000, action.altFt)) };
    case "setMode":
      return { ...state, mode: action.mode };
    case "setOutflowSwitch":
      return { ...state, outflowSwitch: action.position };
    case "setFltAlt":
      return { ...state, fltAltFt: Math.max(0, Math.min(42000, action.altFt)) };
    case "setLandAlt":
      return { ...state, landAltFt: Math.max(-1000, Math.min(14000, action.altFt)) };
    case "setControllerFailed":
      return { ...state, controllerFailed: { ...state.controllerFailed, [action.controller]: action.failed } };
    case "setAutoMotorFailed":
      return { ...state, autoMotorFailed: action.failed };
    case "setOutflowJammed":
      return { ...state, outflowJammed: action.jammed };
    case "setLeak":
      return { ...state, leak: action.leak };
    case "silenceAural":
      return cabinAltitudeFt(state) > CABIN_ALTITUDE_WARNING_FT ? { ...state, auralSilenced: true } : state;
    case "acknowledgeLatched":
      return state.latched.length && inhibitionWindow(state) === null ? { ...state, latched: [] } : state;
    case "resetMasks":
      return cabinAltitudeFt(state) > PASS_OXY_FT ? state : { ...state, masksDeployed: false };
  }
}

// ---------------------------------------------------------------------------
// Indicaciones

/** Condiciones de las precauciones, antes de la inhibición. */
function rawCautions(state: PressurizationState): Record<PressurizationCautionId, boolean> {
  const config = DESIGNS[state.design];
  const inControl = controllerInControl(state);
  const autoModeLost =
    state.mode !== "MAN" &&
    (inControl === null || state.outflowJammed || (state.mode === "AUTO" && inControl !== state.primaryController));
  const diffPsi = diffPressurePsi(state);
  const cabinFt = cabinAltitudeFt(state);
  const limitsExceeded =
    config.autoFailOnLimits &&
    state.mode !== "MAN" &&
    (diffPsi > DIFF_PRESS_ALERT_PSI ||
      Math.abs(state.cabinRateFpm) > ORIGINAL_AUTO_FAIL_RATE_FPM ||
      cabinFt > ORIGINAL_AUTO_FAIL_CABIN_FT);
  return {
    "auto-fail": autoModeLost || limitsExceeded,
    "off-sched": state.offSchedule && !onGround(state.phase),
    "diff-press": config.ownCautions && diffPsi > DIFF_PRESS_ALERT_PSI,
    "cabin-rate": config.ownCautions && state.rateHighS >= CABIN_RATE_ALERT_S,
  };
}

export interface PressurizationIndications {
  aircraftAltFt: number;
  cabinAltFt: number;
  diffPsi: number;
  cabinRateFpm: number;
  outflowPosition: number;
  /** Apertura de las válvulas de alivio positivo y negativo, 0 a 1. */
  reliefOpening: number;
  negativeReliefOpening: number;
  /** Caudales [kg/s]: entrada de los packs y salida por cada camino (negativo, entra). */
  flows: { inflow: number; outflow: number; leak: number; relief: number; negativeRelief: number };
  controllerInControl: ControllerId | null;
  inhibition: "takeoff" | "landing" | null;
  /** Precauciones encendidas (después de la inhibición). */
  cautions: Record<PressurizationCautionId, boolean>;
  /** Precauciones que están inhibidas en este momento. */
  inhibitedCautions: PressurizationCautionId[];
  altnLight: boolean;
  manualLight: boolean;
  cabinAltitudeLight: boolean;
  passOxyLight: boolean;
  /** Aviso sonoro de altitud de cabina que está sonando, o null. */
  aural: "horn" | "voice" | null;
  /** Presostatos de la outflow cerrándola (TP6). */
  outflowAutoClosing: boolean;
}

export function pressurizationIndications(state: PressurizationState): PressurizationIndications {
  const config = DESIGNS[state.design];
  const outsidePa = isaPressurePa(state.aircraftAltFt);
  const d = state.cabinPa - outsidePa;
  const flows = cabinOutflow(state, state.cabinPa, outsidePa, state.outflowPosition);
  const cabinAltFt = cabinAltitudeFt(state);
  const inhibition = inhibitionWindow(state);
  const raw = rawCautions(state);
  const ids = Object.keys(raw) as PressurizationCautionId[];
  const shown = (id: PressurizationCautionId) => raw[id] || state.latched.includes(id);
  const cautions = Object.fromEntries(ids.map((id) => [id, inhibition === null && shown(id)])) as Record<
    PressurizationCautionId,
    boolean
  >;
  const inControl = controllerInControl(state);
  const warning = cabinAltFt > CABIN_ALTITUDE_WARNING_FT;
  return {
    aircraftAltFt: state.aircraftAltFt,
    cabinAltFt,
    diffPsi: d / PSI_PA,
    cabinRateFpm: state.cabinRateFpm,
    outflowPosition: state.outflowPosition,
    reliefOpening: reliefArea(d) / (2 * RELIEF_AREA_M2),
    negativeReliefOpening: negativeReliefArea(d) / NEGATIVE_RELIEF_AREA_M2,
    flows: {
      inflow: state.inflowKgS,
      outflow: flows.outflow,
      leak: flows.leak,
      relief: flows.relief,
      negativeRelief: flows.negativeRelief,
    },
    controllerInControl: inControl,
    inhibition,
    cautions,
    inhibitedCautions: inhibition === null ? [] : ids.filter(shown),
    altnLight: state.mode === "ALTN" || (state.mode === "AUTO" && inControl !== null && inControl !== state.primaryController),
    manualLight: state.mode === "MAN",
    cabinAltitudeLight: warning,
    passOxyLight: state.masksDeployed,
    aural: warning && !state.auralSilenced ? config.aural : null,
    outflowAutoClosing: config.outflowAutoCloseFt !== null && cabinAltFt > config.outflowAutoCloseFt,
  };
}
