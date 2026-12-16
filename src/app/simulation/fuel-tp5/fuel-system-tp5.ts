// Sistema de combustible rediseñado en el TP5 (alternativa B), con la misma
// filosofía que el modelo del avión original (../fuel/fuel-system.ts): todo
// es puro; el contexto de React sólo guarda el estado, lo pasa por
// fuelSystemTp5Reducer, cronometra el recorrido de las válvulas y avanza los
// caudales.
//
// Fuente: informe del TP5, secciones 2.3 (caudales), 2.4 (tanques), 2.5
// (arquitectura y componentes), 2.6 (succión), 2.7 (bombas) y
// docs/contexto/09_decisiones.md (decisión 5: lógica de transferencia).
//
// Arquitectura:
//   - 4 tanques integrales: interior 1 y 2 (del eje a 8,0 m, incluyen el
//     cajón central, separados en el eje) y exterior 1 y 2 (8,0 a 14,0 m).
//   - 2 bombas por tanque interior, en la celda colectora (larguero trasero
//     del cajón central). Cada una, sola, alimenta los dos motores.
//   - Retención de succión en paralelo con las bombas (el motor aspira de su
//     tanque interior si fallan las dos bombas de su lado).
//   - Crossfeed entre los dos colectores; APU desde el colector izquierdo.
//   - 2 válvulas de transferencia motorizadas por costilla estanca,
//     normalmente cerradas; el exterior descarga al interior por gravedad.
//     2 detectores de nivel por tanque interior: cualquiera de los dos abre
//     las dos válvulas de su lado (basta una válvula y un detector) y quedan
//     abiertas hasta la próxima carga. Switch XFER AUTO / OPEN de respaldo.
//   - Carga a presión por un punto (ala derecha), una válvula por tanque con
//     corte por nivel alto, y válvula manual de descarga en tierra.

import type { EngineId } from "../fire/fire-protection";
import type { FlightPhase } from "../flight/flight-phase";
import { ENGINE_FUEL_FLOW_KG_S, NGS_OPERATING_PHASES, type NgsInputs } from "../fuel/fuel-system";
import type {
  FeedKind,
  FeedSide,
  FireShutoffInputs,
  FuelCaution,
  NgsStatus,
  StartLeverPosition,
  ValveLight,
} from "../fuel/fuel-system";

export type { FeedKind, FeedSide, FuelCaution, StartLeverPosition, ValveLight } from "../fuel/fuel-system";

export type Tp5TankId = "outer1" | "inner1" | "inner2" | "outer2";
export type Tp5InnerTankId = "inner1" | "inner2";
export type Tp5PumpId = "p1a" | "p1b" | "p2a" | "p2b";
export type Tp5TransferValveId = "xfer1a" | "xfer1b" | "xfer2a" | "xfer2b";
export type Tp5MotorValveId = "spar1" | "spar2" | "crossfeed" | "apu" | Tp5TransferValveId;
export type Tp5DetectorId = "det1a" | "det1b" | "det2a" | "det2b";
/** Switch de respaldo de la transferencia, uno por lado. */
export type Tp5TransferSwitch = "AUTO" | "OPEN";

export const TP5_TANKS: Tp5TankId[] = ["outer1", "inner1", "inner2", "outer2"];
export const TP5_SIDES: FeedSide[] = ["left", "right"];
export const TP5_TRANSFER_VALVES: Tp5TransferValveId[] = ["xfer1a", "xfer1b", "xfer2a", "xfer2b"];
export const TP5_MOTOR_VALVES: Tp5MotorValveId[] = ["spar1", "spar2", "crossfeed", "apu", ...TP5_TRANSFER_VALVES];
export const TP5_DETECTORS: Tp5DetectorId[] = ["det1a", "det1b", "det2a", "det2b"];
const ENGINES: EngineId[] = ["eng1", "eng2"];

export const TP5_TANK_INFO: Record<Tp5TankId, { side: FeedSide; kind: "inner" | "outer"; label: string; name: string }> = {
  outer1: { side: "left", kind: "outer", label: "OUTER 1", name: "tanque exterior 1" },
  inner1: { side: "left", kind: "inner", label: "INNER 1", name: "tanque interior 1" },
  inner2: { side: "right", kind: "inner", label: "INNER 2", name: "tanque interior 2" },
  outer2: { side: "right", kind: "outer", label: "OUTER 2", name: "tanque exterior 2" },
};
export const SIDE_INNER: Record<FeedSide, Tp5InnerTankId> = { left: "inner1", right: "inner2" };
export const SIDE_OUTER: Record<FeedSide, "outer1" | "outer2"> = { left: "outer1", right: "outer2" };

/** Bomba A (interior, y = 0,9 m) y B (exterior, y = 1,6 m) de cada celda colectora (TP5 2.5). */
export const TP5_PUMPS: Record<Tp5PumpId, { side: FeedSide; label: string }> = {
  p1a: { side: "left", label: "1A" },
  p1b: { side: "left", label: "1B" },
  p2a: { side: "right", label: "2A" },
  p2b: { side: "right", label: "2B" },
};
export const TP5_PUMP_IDS = Object.keys(TP5_PUMPS) as Tp5PumpId[];

export const TP5_TRANSFER: Record<Tp5TransferValveId, { side: FeedSide; label: string }> = {
  xfer1a: { side: "left", label: "1A" },
  xfer1b: { side: "left", label: "1B" },
  xfer2a: { side: "right", label: "2A" },
  xfer2b: { side: "right", label: "2B" },
};
export const TP5_DETECTOR: Record<Tp5DetectorId, { side: FeedSide; label: string }> = {
  det1a: { side: "left", label: "1A" },
  det1b: { side: "left", label: "1B" },
  det2a: { side: "right", label: "2A" },
  det2b: { side: "right", label: "2B" },
};

export interface Tp5Feed {
  kind: FeedKind;
  /** Bombas (presión) o el tanque (succión) de donde sale el combustible. */
  pumps: Tp5PumpId[];
  tanks: Tp5TankId[];
}

export const ENGINE_SIDE: Record<EngineId, FeedSide> = { eng1: "left", eng2: "right" };
const SPAR_VALVE: Record<EngineId, Tp5MotorValveId> = { eng1: "spar1", eng2: "spar2" };

// ---------------------------------------------------------------------------
// Datos del TP5

/** Densidad del Jet A-1 del TP5 (2.6) y del FCOM 12.20.4. */
export const FUEL_DENSITY_KG_PER_L = 0.8029;
/** Capacidad utilizable: 10 740 L por interior y 2273 L por exterior (TP5 2.4, tabla de capacidades). */
export const TP5_TANK_CAPACITY_KG: Record<Tp5TankId, number> = {
  outer1: Math.round(2273 * FUEL_DENSITY_KG_PER_L),
  inner1: Math.round(10740 * FUEL_DENSITY_KG_PER_L),
  inner2: Math.round(10740 * FUEL_DENSITY_KG_PER_L),
  outer2: Math.round(2273 * FUEL_DENSITY_KG_PER_L),
};

/**
 * Los detectores ordenan abrir la transferencia cuando el interior baja a este
 * nivel (TP5, decisión 5: «nivel mínimo», esquema de los tanques exteriores
 * del A320, que abren sus válvulas con 750 kg en el interior). Propuesta del
 * simulador: registrar el valor adoptado en 09_decisiones.md.
 */
export const XFER_START_KG = 750;
/**
 * Caudal por gravedad de una válvula de transferencia de 2,5 in con 10 cm de
 * combustible encima: el caudal de diseño de un motor, 2,28 L/s (TP5 2.5,
 * ec. del orificio). Se toma constante: es el caso de menor caudal.
 */
export const XFER_FLOW_PER_VALVE_KG_S = 2.28 * FUEL_DENSITY_KG_PER_L;
/**
 * TRANSFER FAIL (decisión 5: «combustible en el exterior con el interior
 * bajo»): interior por debajo de 600 kg con más de 50 kg en el exterior.
 * Propuesta del simulador: avisa antes que LOW (453 kg).
 */
export const XFER_FAIL_INNER_KG = 600;
export const XFER_FAIL_OUTER_KG = 50;

// Alertas de cantidad, con la histéresis del avión original (FCOM 12.10.5-6)
export const LOW_ALERT_KG = 453;
export const LOW_CLEAR_KG = 567;
export const IMBAL_ALERT_KG = 453;
export const IMBAL_CLEAR_KG = 91;

/** Elección del simulador, igual que en el original: recorrido de las válvulas motorizadas de 28 V CC. */
export const MOTOR_VALVE_TRAVEL_MS = 2_000;

/**
 * Altitud máxima con alimentación por succión en crucero (TP5 2.6, figura
 * altitud_succion: ≈ 32 400 ft con el caudal de crucero). Más arriba la
 * succión no alcanza: hay que descender o abrir el crossfeed (decisión 53).
 */
export const SUCTION_CEILING_FT = 32_400;

/** Consumo de los motores por fase: la misma tabla que el avión original. */
export { ENGINE_FUEL_FLOW_KG_S };
/** APU: el mismo valor que el avión original (b737.org.uk, ≈ 160 kg/h). */
export const APU_FUEL_FLOW_KG_S = 160 / 3600;
/** Camión: 300 gal/min = 1136 L/min (TP5 2.5, línea de carga). */
export const REFUEL_FLOW_KG_S = (1136 * FUEL_DENSITY_KG_PER_L) / 60;
/** Una bomba de alimentación: 13 190 kg/h, el caudal de diseño (TP5 2.7). */
export const PUMP_FLOW_KG_S = 13_190 / 3600;

// ---------------------------------------------------------------------------
// Alertas e inhibición por fase (paso 13 del TP5)

export type Tp5AlertId = "lowPressure" | "filterBypass" | "xferFail" | "low" | "imbal";

/**
 * Tabla de alertas de la B. «Caution»: luz ámbar en el panel FUEL más MASTER
 * CAUTION y el anunciador FUEL. «Display»: mensaje ámbar en el display de
 * cantidad. En las fases inhibidas la luz del componente sigue encendida
 * (indica su estado), pero no se enciende MASTER CAUTION ni el mensaje del
 * display, para no distraer en el despegue y el aterrizaje. Propuesta del
 * simulador para la sección 2.10.
 */
export const TP5_ALERTS: Record<
  Tp5AlertId,
  { name: string; kind: "caution" | "display"; cause: string; inhibitedIn: FlightPhase[] }
> = {
  lowPressure: {
    name: "LOW PRESSURE",
    kind: "caution",
    cause: "Presión de salida baja de una bomba (falla, switch en OFF o sin combustible); con una sola bomba de un lado, MASTER CAUTION sólo con recall",
    inhibitedIn: ["TAKEOFF", "LANDING"],
  },
  filterBypass: {
    name: "FILTER BYPASS",
    kind: "caution",
    cause: "Filtro del motor contaminado: bypass inminente",
    inhibitedIn: ["TAKEOFF", "LANDING"],
  },
  xferFail: {
    name: "XFER FAIL",
    kind: "caution",
    cause: `Combustible en el exterior (> ${XFER_FAIL_OUTER_KG} kg) con el interior bajo (< ${XFER_FAIL_INNER_KG} kg): falló la transferencia`,
    inhibitedIn: ["GATE", "TAXI_OUT", "TAKEOFF", "LANDING", "TAXI_IN"],
  },
  low: {
    name: "LOW",
    kind: "display",
    cause: `Tanque interior por debajo de ${LOW_ALERT_KG} kg (se apaga por encima de ${LOW_CLEAR_KG} kg)`,
    inhibitedIn: [],
  },
  imbal: {
    name: "IMBAL",
    kind: "display",
    cause: `Diferencia entre las alas (interior + exterior) mayor que ${IMBAL_ALERT_KG} kg (se apaga por debajo de ${IMBAL_CLEAR_KG} kg); se inhibe con LOW`,
    inhibitedIn: ["TAKEOFF", "LANDING"],
  },
};

export const alertInhibited = (alert: Tp5AlertId, phase: FlightPhase) =>
  TP5_ALERTS[alert].inhibitedIn.includes(phase);

// ---------------------------------------------------------------------------
// Estado

export interface FuelSystemTp5State {
  quantityKg: Record<Tp5TankId, number>;
  /** Sensor de temperatura en el tanque interior izquierdo (TP5 2.5, componente 17). */
  fuelTempC: number;

  // Fallas, inyectadas desde la vista en planta
  pumpFailed: Record<Tp5PumpId, boolean>;
  filterClogged: Record<EngineId, boolean>;
  valveStuck: Record<Tp5MotorValveId, boolean>;
  /** Detector de nivel fallado: no detecta el nivel bajo. */
  detectorFailed: Record<Tp5DetectorId, boolean>;
  ngsStatus: NgsStatus;

  // Panel FUEL y pedestal
  pumpSwitches: Record<Tp5PumpId, boolean>;
  crossfeedSelector: boolean;
  xferSwitches: Record<FeedSide, Tp5TransferSwitch>;
  startLevers: Record<EngineId, StartLeverPosition>;

  // Estación de carga (ala derecha)
  fuelingDoorOpen: boolean;
  fuelingValveSwitches: Record<Tp5TankId, boolean>;
  /** Válvula manual de descarga en tierra (componente 13): une la alimentación derecha con la línea de carga. */
  manualDefuelValveOpen: boolean;
  fuelTruckConnected: boolean;

  // Condición de vuelo, la fija el contexto con la fase de vuelo
  flightPhase: FlightPhase;
  /** Condiciones de otros sistemas que apagan el NGS, como en el original. */
  ngsInputs: NgsInputs;
  altitudeFt: number;

  running: Record<EngineId | "apu", boolean>;
  fire: FireShutoffInputs;

  // Estado dinámico
  valveOpen: Record<Tp5MotorValveId, boolean>;
  /** Transferencia ordenada por los detectores: queda así hasta la próxima carga. */
  xferLatched: Record<FeedSide, boolean>;
  alerts: { low: Record<FeedSide, boolean>; imbal: boolean };
}

const byEngine = <T>(fn: (engine: EngineId) => T) =>
  ({ eng1: fn("eng1"), eng2: fn("eng2") }) as Record<EngineId, T>;
const byPump = <T>(fn: (pump: Tp5PumpId) => T) =>
  Object.fromEntries(TP5_PUMP_IDS.map((pump) => [pump, fn(pump)])) as Record<Tp5PumpId, T>;
const byTank = <T>(fn: (tank: Tp5TankId) => T) =>
  Object.fromEntries(TP5_TANKS.map((tank) => [tank, fn(tank)])) as Record<Tp5TankId, T>;
const byValve = <T>(fn: (valve: Tp5MotorValveId) => T) =>
  Object.fromEntries(TP5_MOTOR_VALVES.map((valve) => [valve, fn(valve)])) as Record<Tp5MotorValveId, T>;
const bySide = <T>(fn: (side: FeedSide) => T) => ({ left: fn("left"), right: fn("right") }) as Record<FeedSide, T>;

/**
 * Listo para rodar con el combustible de la misión del TP5 (2.3: 20 220 kg):
 * exteriores llenos y el resto repartido en los interiores. Motores andando y
 * las cuatro bombas en ON.
 */
export const INITIAL_FUEL_SYSTEM_TP5: FuelSystemTp5State = {
  quantityKg: {
    outer1: TP5_TANK_CAPACITY_KG.outer1,
    inner1: (20_220 - 2 * TP5_TANK_CAPACITY_KG.outer1) / 2,
    inner2: (20_220 - 2 * TP5_TANK_CAPACITY_KG.outer2) / 2,
    outer2: TP5_TANK_CAPACITY_KG.outer2,
  },
  fuelTempC: 15,
  pumpFailed: byPump(() => false),
  filterClogged: byEngine(() => false),
  valveStuck: byValve(() => false),
  detectorFailed: { det1a: false, det1b: false, det2a: false, det2b: false },
  ngsStatus: "operational",
  pumpSwitches: byPump(() => true),
  crossfeedSelector: false,
  xferSwitches: { left: "AUTO", right: "AUTO" },
  startLevers: byEngine(() => "IDLE"),
  fuelingDoorOpen: false,
  fuelingValveSwitches: byTank(() => false),
  manualDefuelValveOpen: false,
  fuelTruckConnected: false,
  flightPhase: "GATE",
  ngsInputs: { smokeDetected: false, leftPackOverheat: false },
  altitudeFt: 0,
  running: { eng1: true, eng2: true, apu: false },
  fire: { engineFireSwitch: byEngine(() => false), apuShutoff: false, apuAutoShutdown: false },
  valveOpen: byValve((valve) => valve === "spar1" || valve === "spar2"),
  xferLatched: { left: false, right: false },
  alerts: { low: { left: false, right: false }, imbal: false },
};

// ---------------------------------------------------------------------------
// Válvulas

export const sparValveCommanded = (state: FuelSystemTp5State, engine: EngineId) =>
  state.startLevers[engine] === "IDLE" && !state.fire.engineFireSwitch[engine];

/** Transferencia ordenada en un lado: detectores (enclavada) o switch en OPEN. */
export const transferCommanded = (state: FuelSystemTp5State, side: FeedSide) =>
  state.xferSwitches[side] === "OPEN" || state.xferLatched[side];

export function valveCommand(state: FuelSystemTp5State, valve: Tp5MotorValveId): boolean {
  switch (valve) {
    case "spar1":
      return sparValveCommanded(state, "eng1");
    case "spar2":
      return sparValveCommanded(state, "eng2");
    case "crossfeed":
      return state.crossfeedSelector;
    case "apu":
      return state.running.apu && !state.fire.apuShutoff;
    default:
      return transferCommanded(state, TP5_TRANSFER[valve].side);
  }
}

export const valveDisagrees = (state: FuelSystemTp5State, valve: Tp5MotorValveId) =>
  state.valveOpen[valve] !== valveCommand(state, valve);

const valveOpening = (state: FuelSystemTp5State, valve: Tp5MotorValveId) =>
  state.valveOpen[valve] || (valveCommand(state, valve) && !state.valveStuck[valve]);

/** La válvula del motor (HMU) sigue a la start lever y sólo abre con el motor girando. */
export const engineValveOpen = (state: FuelSystemTp5State, engine: EngineId) =>
  sparValveCommanded(state, engine) && state.running[engine];

/** Detector que ve el interior por debajo del nivel de transferencia. */
export const detectorTripped = (state: FuelSystemTp5State, detector: Tp5DetectorId) =>
  !state.detectorFailed[detector] && state.quantityKg[SIDE_INNER[TP5_DETECTOR[detector].side]] <= XFER_START_KG;

// ---------------------------------------------------------------------------
// Bombas y alimentación

export function pumpOperating(state: FuelSystemTp5State, pump: Tp5PumpId): boolean {
  if (!state.pumpSwitches[pump] || state.pumpFailed[pump]) return false;
  return state.quantityKg[SIDE_INNER[TP5_PUMPS[pump].side]] > 0;
}

/** LOW PRESSURE: la bomba no da presión, incluso con su switch en OFF. */
export const pumpLowPressureLit = (state: FuelSystemTp5State, pump: Tp5PumpId) => !pumpOperating(state, pump);

export function connectedSides(state: FuelSystemTp5State, side: FeedSide): FeedSide[] {
  return state.valveOpen.crossfeed ? ["left", "right"] : [side];
}

/**
 * Presión en un colector: las cuatro bombas son iguales, así que con el
 * crossfeed abierto alimentan todas las que andan, de los dos lados. Para
 * corregir un desbalance se apagan las bombas del lado liviano (TP5 2.6).
 */
export function manifoldPressure(state: FuelSystemTp5State, side: FeedSide): Tp5Feed {
  const sides = connectedSides(state, side);
  const pumps = TP5_PUMP_IDS.filter((pump) => sides.includes(TP5_PUMPS[pump].side) && pumpOperating(state, pump));
  if (pumps.length === 0) return { kind: "none", pumps: [], tanks: [] };
  return { kind: "pressure", pumps, tanks: pumps.map((pump) => SIDE_INNER[TP5_PUMPS[pump].side]) };
}

/** La succión sólo alcanza por debajo del techo de succión (TP5 2.6). */
export const suctionAvailable = (state: FuelSystemTp5State) => state.altitudeFt <= SUCTION_CEILING_FT;

/**
 * Combustible en el colector de un motor: presión de bombas, o succión desde
 * su tanque interior por la retención de succión (componente 2).
 */
export function engineFeed(state: FuelSystemTp5State, engine: EngineId): Tp5Feed {
  const side = ENGINE_SIDE[engine];
  const pressure = manifoldPressure(state, side);
  if (pressure.kind === "pressure") return pressure;
  const tank = SIDE_INNER[side];
  return state.quantityKg[tank] > 0 && suctionAvailable(state)
    ? { kind: "suction", pumps: [], tanks: [tank] }
    : { kind: "none", pumps: [], tanks: [] };
}

/** La línea del APU sale del colector izquierdo: el APU también arranca por succión (TP5 2.5). */
export function apuFeed(state: FuelSystemTp5State): Tp5Feed {
  const pressure = manifoldPressure(state, "left");
  if (pressure.kind === "pressure") return pressure;
  return state.quantityKg.inner1 > 0 && suctionAvailable(state)
    ? { kind: "suction", pumps: [], tanks: ["inner1"] }
    : { kind: "none", pumps: [], tanks: [] };
}

export function engineFuelCut(state: FuelSystemTp5State, engine: EngineId): string | null {
  if (state.fire.engineFireSwitch[engine]) return "fire switch tirado (válvula de corte del motor cerrada)";
  if (state.startLevers[engine] === "CUTOFF") return "start lever en CUTOFF";
  if (!valveOpening(state, SPAR_VALVE[engine])) return "válvula de corte del motor trabada cerrada";
  if (engineFeed(state, engine).kind === "none") {
    return state.quantityKg[SIDE_INNER[ENGINE_SIDE[engine]]] > 0
      ? `sin presión de bombas y la succión no alcanza por encima de ${SUCTION_CEILING_FT} ft`
      : "sin combustible en el colector (ni presión ni succión)";
  }
  return null;
}

export function engineStartBlocked(state: FuelSystemTp5State, engine: EngineId): string | null {
  return engineFuelCut({ ...state, startLevers: { ...state.startLevers, [engine]: "IDLE" } }, engine);
}

export function apuFuelCut(state: FuelSystemTp5State): string | null {
  if (state.fire.apuShutoff) return "válvula de corte del APU cerrada (fire switch del APU o manija P28)";
  if (state.fire.apuAutoShutdown) return "fuego detectado: el APU se apaga solo";
  if (!state.valveOpen.apu && state.valveStuck.apu) return "válvula de corte del APU trabada cerrada";
  if (apuFeed(state).kind === "none") return "sin combustible (interior 1 vacío o succión por encima del techo)";
  return null;
}

// ---------------------------------------------------------------------------
// Transferencia por gravedad

export const transferValvesOpen = (state: FuelSystemTp5State, side: FeedSide) =>
  TP5_TRANSFER_VALVES.filter((valve) => TP5_TRANSFER[valve].side === side && state.valveOpen[valve]);

/** Combustible pasando del exterior al interior: alguna válvula abierta, exterior con combustible e interior con lugar. */
export function transferActive(state: FuelSystemTp5State, side: FeedSide): boolean {
  return (
    transferValvesOpen(state, side).length > 0 &&
    state.quantityKg[SIDE_OUTER[side]] > 0 &&
    state.quantityKg[SIDE_INNER[side]] < TP5_TANK_CAPACITY_KG[SIDE_INNER[side]]
  );
}

// ---------------------------------------------------------------------------
// Estación de carga

export const fuelingPanelPowered = (state: FuelSystemTp5State) => state.fuelingDoorOpen;

/** Bombas que empujan por la válvula de descarga en tierra (lado derecho y lo que una el crossfeed). */
function defuelFeed(state: FuelSystemTp5State): Tp5Feed {
  if (!state.manualDefuelValveOpen) return { kind: "none", pumps: [], tanks: [] };
  return manifoldPressure(state, "right");
}

export function fuelingValveOpen(state: FuelSystemTp5State, tank: Tp5TankId): boolean {
  if (!state.fuelingValveSwitches[tank] || !fuelingPanelPowered(state)) return false;
  if (state.quantityKg[tank] >= TP5_TANK_CAPACITY_KG[tank]) return false;
  if (state.fuelTruckConnected) return true;
  // Transferencia en tierra: las bombas empujan por la válvula de descarga hacia otro tanque
  const feed = defuelFeed(state);
  return feed.kind === "pressure" && feed.tanks.some((source) => source !== tank);
}

/** Descarga al camión: válvula de descarga abierta, camión conectado, bombas andando y ninguna válvula de carga abierta. */
export function defuelingToTruck(state: FuelSystemTp5State): boolean {
  return (
    state.fuelTruckConnected &&
    defuelFeed(state).kind === "pressure" &&
    !TP5_TANKS.some((tank) => fuelingValveOpen(state, tank))
  );
}

// ---------------------------------------------------------------------------
// NGS

/**
 * El NGS inertiza los tanques interiores con la misma lógica que el original
 * (FCOM 12.20.1): en vuelo, con los dos motores andando, sin humo ni
 * sobretemperatura del pack izquierdo y sin cargar un tanque interior.
 */
export function ngsOperating(state: FuelSystemTp5State): boolean {
  return (
    state.ngsStatus !== "inoperative" &&
    NGS_OPERATING_PHASES.includes(state.flightPhase) &&
    state.running.eng1 &&
    state.running.eng2 &&
    !state.ngsInputs.smokeDetected &&
    !state.ngsInputs.leftPackOverheat &&
    !fuelingValveOpen(state, "inner1") &&
    !fuelingValveOpen(state, "inner2")
  );
}

// ---------------------------------------------------------------------------
// Indicaciones

const closedLight = (open: boolean, commanded: boolean): ValveLight =>
  open !== commanded ? "bright" : open ? "off" : "dim";
/** Luz VALVE OPEN (crossfeed y transferencia): tenue abierta, brillante en tránsito o en desacuerdo. */
const openLight = (state: FuelSystemTp5State, valve: Tp5MotorValveId): ValveLight =>
  valveDisagrees(state, valve) ? "bright" : state.valveOpen[valve] ? "dim" : "off";

const sideTotal = (q: Record<Tp5TankId, number>, side: FeedSide) => q[SIDE_INNER[side]] + q[SIDE_OUTER[side]];

/** Condición de XFER FAIL de un lado (sin inhibir). */
export const xferFailCondition = (state: FuelSystemTp5State, side: FeedSide) =>
  state.quantityKg[SIDE_INNER[side]] < XFER_FAIL_INNER_KG && state.quantityKg[SIDE_OUTER[side]] > XFER_FAIL_OUTER_KG;

export function getFuelTp5Indications(state: FuelSystemTp5State) {
  const phase = state.flightPhase;
  const pumps = byPump((pump) => ({
    operating: pumpOperating(state, pump),
    lowPressureLit: pumpLowPressureLit(state, pump),
  }));
  const engines = byEngine((engine) => {
    const commanded = sparValveCommanded(state, engine);
    const spar = SPAR_VALVE[engine];
    const engineOpen = engineValveOpen(state, engine);
    return {
      feed: engineFeed(state, engine),
      fuelCut: engineFuelCut(state, engine),
      engineValveOpen: engineOpen,
      engineValveLight: closedLight(engineOpen, commanded),
      sparValveLight: closedLight(state.valveOpen[spar], valveCommand(state, spar)),
      filterBypassLit: state.filterClogged[engine],
      flowing: state.running[engine],
    };
  });
  const transfer = bySide((side) => ({
    commanded: transferCommanded(state, side),
    active: transferActive(state, side),
    failLit: xferFailCondition(state, side),
  }));

  const q = state.quantityKg;
  const totalKg = TP5_TANKS.reduce((sum, tank) => sum + q[tank], 0);
  const low = state.alerts.low;
  const anyLow = low.left || low.right;
  const lowerSide: FeedSide = sideTotal(q, "left") <= sideTotal(q, "right") ? "left" : "right";
  const displayLow = alertInhibited("low", phase) ? { left: false, right: false } : low;
  const panelPowered = fuelingPanelPowered(state);

  return {
    pumps,
    engines,
    crossfeedLight: openLight(state, "crossfeed"),
    transferLights: Object.fromEntries(
      TP5_TRANSFER_VALVES.map((valve) => [valve, openLight(state, valve)]),
    ) as Record<Tp5TransferValveId, ValveLight>,
    transfer,
    detectors: Object.fromEntries(
      TP5_DETECTORS.map((detector) => [detector, detectorTripped(state, detector)]),
    ) as Record<Tp5DetectorId, boolean>,
    apu: { feed: apuFeed(state), fuelCut: apuFuelCut(state), flowing: state.running.apu },
    fuelTempC: state.fuelTempC,
    quantityKg: q,
    totalKg,
    /** Mensajes del display de cantidad, ya inhibidos por fase. */
    lowAlert: displayLow,
    imbalAlert: state.alerts.imbal && !anyLow && !alertInhibited("imbal", phase) ? lowerSide : null,
    xferFailAlert: bySide((side) => transfer[side].failLit && !alertInhibited("xferFail", phase)),
    suctionAvailable: suctionAvailable(state),
    fueling: {
      panelPowered,
      valveOpen: byTank((tank) => fuelingValveOpen(state, tank)),
      valveLightLit: byTank(
        (tank) => panelPowered && state.fuelingValveSwitches[tank] && q[tank] < TP5_TANK_CAPACITY_KG[tank],
      ),
      defuelFeed: defuelFeed(state),
      defuelingToTruck: defuelingToTruck(state),
    },
    ngs: {
      status: state.ngsStatus,
      operating: ngsOperating(state),
    },
  };
}

export type FuelTp5Indications = ReturnType<typeof getFuelTp5Indications>;

/**
 * Luces que encienden MASTER CAUTION y el anunciador FUEL, sin las inhibidas
 * en la fase actual. Dos LOW PRESSURE del mismo lado: MASTER CAUTION; una
 * sola: sólo con recall (como el original).
 */
export function fuelTp5Cautions(state: FuelSystemTp5State): FuelCaution[] {
  const phase = state.flightPhase;
  const cautions: FuelCaution[] = [];
  if (!alertInhibited("lowPressure", phase)) {
    for (const side of TP5_SIDES) {
      const lit = TP5_PUMP_IDS.filter((pump) => TP5_PUMPS[pump].side === side && pumpLowPressureLit(state, pump));
      if (lit.length === 2) cautions.push({ id: `tp5-low-pressure-${side}` });
      else if (lit.length === 1) cautions.push({ id: `tp5-low-pressure-${lit[0]}`, recallOnly: true });
    }
  }
  if (!alertInhibited("filterBypass", phase)) {
    for (const engine of ENGINES) {
      if (state.filterClogged[engine]) cautions.push({ id: `tp5-filter-bypass-${engine}` });
    }
  }
  if (!alertInhibited("xferFail", phase)) {
    for (const side of TP5_SIDES) {
      if (xferFailCondition(state, side)) cautions.push({ id: `tp5-xfer-fail-${side}` });
    }
  }
  return cautions;
}

// ---------------------------------------------------------------------------
// Reducer

export type FuelSystemTp5Action =
  | { type: "setQuantity"; tank: Tp5TankId; kg: number }
  | { type: "setFuelTemp"; celsius: number }
  | { type: "setPumpFailed"; pump: Tp5PumpId; failed: boolean }
  | { type: "setFilterClogged"; engine: EngineId; clogged: boolean }
  | { type: "setValveStuck"; valve: Tp5MotorValveId; stuck: boolean }
  | { type: "setDetectorFailed"; detector: Tp5DetectorId; failed: boolean }
  | { type: "setNgsStatus"; status: NgsStatus }
  | { type: "setPumpSwitch"; pump: Tp5PumpId; on: boolean }
  | { type: "setCrossfeed"; open: boolean }
  | { type: "setXferSwitch"; side: FeedSide; position: Tp5TransferSwitch }
  | { type: "setStartLever"; engine: EngineId; position: StartLeverPosition }
  | { type: "startEngine"; engine: EngineId }
  | { type: "stopEngine"; engine: EngineId }
  | { type: "startApu" }
  | { type: "stopApu" }
  | { type: "setFuelingDoor"; open: boolean }
  /** Se cierra el popover del panel: la puerta queda abierta mientras haya una válvula de carga en OPEN. */
  | { type: "leaveFuelingPanel" }
  | { type: "setFuelingValveSwitch"; tank: Tp5TankId; open: boolean }
  | { type: "setManualDefuelValve"; open: boolean }
  | { type: "setFuelTruck"; connected: boolean }
  | { type: "setFlightCondition"; phase: FlightPhase; altitudeFt: number }
  | { type: "setNgsInputs"; inputs: Partial<NgsInputs> }
  | { type: "syncFire"; fire: FireShutoffInputs }
  | { type: "completeValveTravel"; valve: Tp5MotorValveId }
  | { type: "tick"; seconds: number };

const clampQuantity = (tank: Tp5TankId, kg: number) => Math.min(TP5_TANK_CAPACITY_KG[tank], Math.max(0, kg));

/** Combustible movido en `seconds`, como cambio de cantidad por tanque. */
export function fuelTp5Flows(state: FuelSystemTp5State, seconds: number): Record<Tp5TankId, number> {
  const delta = byTank(() => 0);
  const drawFrom = (tanks: Tp5TankId[], kg: number) => {
    for (const tank of tanks) delta[tank] -= kg / tanks.length;
  };
  const engineFlow = ENGINE_FUEL_FLOW_KG_S[state.flightPhase];
  for (const engine of ENGINES) {
    if (state.running[engine]) drawFrom(engineFeed(state, engine).tanks, engineFlow * seconds);
  }
  if (state.running.apu) drawFrom(apuFeed(state).tanks, APU_FUEL_FLOW_KG_S * seconds);

  for (const side of TP5_SIDES) {
    if (!transferActive(state, side)) continue;
    const kg = XFER_FLOW_PER_VALVE_KG_S * transferValvesOpen(state, side).length * seconds;
    delta[SIDE_OUTER[side]] -= kg;
    delta[SIDE_INNER[side]] += kg;
  }

  const filling = TP5_TANKS.filter((tank) => fuelingValveOpen(state, tank));
  const feed = defuelFeed(state);
  if (filling.length > 0) {
    if (state.fuelTruckConnected) {
      for (const tank of filling) delta[tank] += (REFUEL_FLOW_KG_S * seconds) / filling.length;
    } else {
      // Un tanque puede ser origen y destino (crossfeed abierto, bombas de los
      // dos lados): sólo se mueve la parte que aportan los otros tanques
      const kg = PUMP_FLOW_KG_S * feed.pumps.length * seconds;
      drawFrom(feed.tanks, kg);
      for (const tank of filling) delta[tank] += kg / filling.length;
    }
  } else if (defuelingToTruck(state)) {
    drawFrom(feed.tanks, PUMP_FLOW_KG_S * feed.pumps.length * seconds);
  }
  return delta;
}

/** Hay algo que mueve combustible (el contexto avanza el tiempo sólo entonces). */
export function fuelTp5Flowing(state: FuelSystemTp5State): boolean {
  return (
    state.running.eng1 ||
    state.running.eng2 ||
    state.running.apu ||
    TP5_SIDES.some((side) => transferActive(state, side)) ||
    TP5_TANKS.some((tank) => fuelingValveOpen(state, tank)) ||
    defuelingToTruck(state)
  );
}

function applyAction(state: FuelSystemTp5State, action: FuelSystemTp5Action): FuelSystemTp5State {
  switch (action.type) {
    case "setQuantity":
      return { ...state, quantityKg: { ...state.quantityKg, [action.tank]: clampQuantity(action.tank, action.kg) } };
    case "setFuelTemp":
      return { ...state, fuelTempC: action.celsius };
    case "setPumpFailed":
      return { ...state, pumpFailed: { ...state.pumpFailed, [action.pump]: action.failed } };
    case "setFilterClogged":
      return { ...state, filterClogged: { ...state.filterClogged, [action.engine]: action.clogged } };
    case "setValveStuck":
      return { ...state, valveStuck: { ...state.valveStuck, [action.valve]: action.stuck } };
    case "setDetectorFailed":
      return { ...state, detectorFailed: { ...state.detectorFailed, [action.detector]: action.failed } };
    case "setNgsStatus":
      return { ...state, ngsStatus: action.status };
    case "setPumpSwitch":
      return { ...state, pumpSwitches: { ...state.pumpSwitches, [action.pump]: action.on } };
    case "setCrossfeed":
      return { ...state, crossfeedSelector: action.open };
    case "setXferSwitch":
      return { ...state, xferSwitches: { ...state.xferSwitches, [action.side]: action.position } };
    case "setStartLever":
      return { ...state, startLevers: { ...state.startLevers, [action.engine]: action.position } };
    case "startEngine": {
      if (state.running[action.engine] || state.fire.engineFireSwitch[action.engine]) return state;
      const next = { ...state, startLevers: { ...state.startLevers, [action.engine]: "IDLE" as const } };
      if (engineFuelCut(next, action.engine)) return next;
      return { ...next, running: { ...next.running, [action.engine]: true } };
    }
    case "stopEngine":
      return { ...state, startLevers: { ...state.startLevers, [action.engine]: "CUTOFF" } };
    case "startApu":
      if (state.running.apu || apuFuelCut(state)) return state;
      return { ...state, running: { ...state.running, apu: true } };
    case "stopApu":
      return { ...state, running: { ...state.running, apu: false } };
    case "setFuelingDoor":
      return { ...state, fuelingDoorOpen: action.open };
    case "leaveFuelingPanel":
      if (!state.fuelingDoorOpen || TP5_TANKS.some((tank) => state.fuelingValveSwitches[tank])) return state;
      return { ...state, fuelingDoorOpen: false };
    case "setFuelingValveSwitch":
      return { ...state, fuelingValveSwitches: { ...state.fuelingValveSwitches, [action.tank]: action.open } };
    case "setManualDefuelValve":
      return { ...state, manualDefuelValveOpen: action.open };
    case "setFuelTruck":
      return { ...state, fuelTruckConnected: action.connected };
    case "setFlightCondition":
      if (state.flightPhase === action.phase && state.altitudeFt === action.altitudeFt) return state;
      return { ...state, flightPhase: action.phase, altitudeFt: action.altitudeFt };
    case "setNgsInputs": {
      const ngsInputs = { ...state.ngsInputs, ...action.inputs };
      return JSON.stringify(ngsInputs) === JSON.stringify(state.ngsInputs) ? state : { ...state, ngsInputs };
    }
    case "syncFire":
      return { ...state, fire: action.fire };
    case "completeValveTravel": {
      const { valve } = action;
      if (state.valveStuck[valve]) return state;
      return { ...state, valveOpen: { ...state.valveOpen, [valve]: valveCommand(state, valve) } };
    }
    case "tick": {
      if (action.seconds <= 0) return state;
      const delta = fuelTp5Flows(state, action.seconds);
      if (TP5_TANKS.every((tank) => delta[tank] === 0)) return state;
      return { ...state, quantityKg: byTank((tank) => clampQuantity(tank, state.quantityKg[tank] + delta[tank])) };
    }
  }
}

/**
 * Consecuencias que valen cambie lo que cambie: motores y APU se paran sin
 * combustible, los detectores enclavan la transferencia (la carga la
 * desenclava) y las alertas siguen su histéresis.
 */
function settle(state: FuelSystemTp5State): FuelSystemTp5State {
  const running = {
    eng1: state.running.eng1 && !engineFuelCut(state, "eng1"),
    eng2: state.running.eng2 && !engineFuelCut(state, "eng2"),
    apu: state.running.apu && !apuFuelCut(state),
  };
  const next: FuelSystemTp5State = { ...state, running };

  const xferLatched = bySide((side) => {
    const refueling = [SIDE_INNER[side], SIDE_OUTER[side]].some((tank) => fuelingValveOpen(next, tank));
    if (refueling) return false;
    const tripped = TP5_DETECTORS.some(
      (detector) => TP5_DETECTOR[detector].side === side && detectorTripped(next, detector),
    );
    return next.xferLatched[side] || tripped;
  });

  const q = next.quantityKg;
  const low = bySide(
    (side) =>
      q[SIDE_INNER[side]] < LOW_ALERT_KG || (next.alerts.low[side] && q[SIDE_INNER[side]] < LOW_CLEAR_KG),
  );
  const imbalance = Math.abs(sideTotal(q, "left") - sideTotal(q, "right"));
  const imbal = imbalance > IMBAL_ALERT_KG || (next.alerts.imbal && imbalance > IMBAL_CLEAR_KG);

  return { ...next, xferLatched, alerts: { low, imbal } };
}

const sameShape = (a: object, b: object) => JSON.stringify(a) === JSON.stringify(b);

export function fuelSystemTp5Reducer(state: FuelSystemTp5State, action: FuelSystemTp5Action): FuelSystemTp5State {
  const next = applyAction(state, action);
  if (next === state) return state;
  const settled = settle(next);
  return {
    ...settled,
    running: sameShape(settled.running, state.running) ? state.running : settled.running,
    xferLatched: sameShape(settled.xferLatched, state.xferLatched) ? state.xferLatched : settled.xferLatched,
    alerts: sameShape(settled.alerts, state.alerts) ? state.alerts : settled.alerts,
  };
}
