"use client";

import { useAircraftVariant } from "../aircraft/aircraft-variant";
import { useFire } from "../fire/fire-context";
import { useFuel } from "../fuel/fuel-context";
import { MOTOR_VALVES, PUMPS, type NgsStatus } from "../fuel/fuel-system";
import { useFuelTp5 } from "../fuel-tp5/fuel-tp5-context";
import { TP5_DETECTORS, TP5_MOTOR_VALVES, TP5_PUMPS } from "../fuel-tp5/fuel-system-tp5";
import { usePneumatic } from "../pneumatic/pneumatic-context";
import { usePressurization } from "../pressurization/pressurization-context";

/** Sistema al que pertenece una falla, para agruparlas en el panel. */
export type FaultSystem = "FUEL" | "FIRE" | "PNEUMATIC" | "ECS" | "PRESSURIZATION" | "ANTI-ICE" | "WINDOW / PROBE HEAT";

export interface ActiveFault {
  id: string;
  system: FaultSystem;
  label: string;
  /** Vuelve ese componente a la normalidad. */
  clear: () => void;
}

export const FAULT_SYSTEMS: FaultSystem[] = ["FUEL", "FIRE", "PNEUMATIC", "ECS", "PRESSURIZATION", "ANTI-ICE", "WINDOW / PROBE HEAT"];

const ENGINE_LABEL = { eng1: "ENG 1", eng2: "ENG 2" } as const;
const VALVE_LABEL: Record<string, string> = {
  spar1: "Spar valve 1",
  spar2: "Spar valve 2",
  crossfeed: "Crossfeed valve",
  apu: "APU fuel valve",
  xfer1a: "Válvula de transferencia 1A",
  xfer1b: "Válvula de transferencia 1B",
  xfer2a: "Válvula de transferencia 2A",
  xfer2b: "Válvula de transferencia 2B",
};
const NGS_LABEL: Record<NgsStatus, string> = { operational: "", degraded: "NGS degradado", inoperative: "NGS inoperativo" };
const LOOP_STATE_LABEL = { overheat: "sobretemperatura", fire: "fuego", failed: "falla del lazo", smoke: "humo" } as const;
const ZONE_LABEL = { flightDeck: "cabina de vuelo", fwdCab: "cabina delantera", aftCab: "cabina trasera" } as const;
const LEAK_LABEL = { small: "Fuga de presión chica (sello de puerta)", large: "Fuga de presión grande (ventana)" } as const;
const WINDOW_LABEL = { sideL: "lateral izquierda", fwdL: "frontal izquierda", fwdR: "frontal derecha", sideR: "lateral derecha" } as const;

/**
 * Registro común de las fallas activas de todos los sistemas. Cada sistema
 * guarda las suyas a su manera (los reducers de combustible y fuego, y estados
 * sueltos en el contexto neumático); este hook las junta en una sola lista y
 * le da a cada una la acción que la saca. El combustible muestra solo las del
 * modelo activo (original o TP5).
 */
export function useActiveFaults(): ActiveFault[] {
  const { variant } = useAircraftVariant();
  const original = useFuel();
  const tp5 = useFuelTp5();
  const fire = useFire();
  const pneumatic = usePneumatic();
  const pressurization = usePressurization();
  const faults: ActiveFault[] = [];
  const add = (system: FaultSystem, id: string, label: string, clear: () => void) => faults.push({ id: `${system}:${id}`, system, label, clear });

  // Combustible
  if (variant === "tp5") {
    const { state, dispatch } = tp5;
    (Object.keys(TP5_PUMPS) as (keyof typeof TP5_PUMPS)[]).forEach((pump) => {
      if (state.pumpFailed[pump]) add("FUEL", `pump-${pump}`, `Bomba ${TP5_PUMPS[pump].label} fallada`, () => dispatch({ type: "setPumpFailed", pump, failed: false }));
    });
    TP5_MOTOR_VALVES.forEach((valve) => {
      if (state.valveStuck[valve]) add("FUEL", `valve-${valve}`, `${VALVE_LABEL[valve]} trabada`, () => dispatch({ type: "setValveStuck", valve, stuck: false }));
    });
    TP5_DETECTORS.forEach((detector) => {
      if (state.detectorFailed[detector])
        add("FUEL", `det-${detector}`, `Detector de nivel ${detector.slice(3).toUpperCase()} fallado`, () => dispatch({ type: "setDetectorFailed", detector, failed: false }));
    });
    (["eng1", "eng2"] as const).forEach((engine) => {
      if (state.filterClogged[engine])
        add("FUEL", `filter-${engine}`, `Filtro de combustible ${ENGINE_LABEL[engine]} contaminado`, () => dispatch({ type: "setFilterClogged", engine, clogged: false }));
    });
    if (state.ngsStatus !== "operational") add("FUEL", "ngs", NGS_LABEL[state.ngsStatus], () => dispatch({ type: "setNgsStatus", status: "operational" }));
  } else {
    const { state, dispatch } = original;
    (Object.keys(PUMPS) as (keyof typeof PUMPS)[]).forEach((pump) => {
      if (state.pumpFailed[pump]) add("FUEL", `pump-${pump}`, `Bomba ${PUMPS[pump].label} fallada`, () => dispatch({ type: "setPumpFailed", pump, failed: false }));
    });
    MOTOR_VALVES.forEach((valve) => {
      if (state.valveStuck[valve]) add("FUEL", `valve-${valve}`, `${VALVE_LABEL[valve]} trabada`, () => dispatch({ type: "setValveStuck", valve, stuck: false }));
    });
    (["eng1", "eng2"] as const).forEach((engine) => {
      if (state.filterClogged[engine])
        add("FUEL", `filter-${engine}`, `Filtro de combustible ${ENGINE_LABEL[engine]} contaminado`, () => dispatch({ type: "setFilterClogged", engine, clogged: false }));
    });
    if (state.ngsStatus !== "operational") add("FUEL", "ngs", NGS_LABEL[state.ngsStatus], () => dispatch({ type: "setNgsStatus", status: "operational" }));
  }

  // Protección contra fuego
  const { state: fs, dispatch: fireDispatch } = fire;
  (["eng1", "eng2"] as const).forEach((engine) =>
    (["A", "B"] as const).forEach((loop) => {
      const condition = fs.engineLoops[engine][loop];
      if (condition !== "normal")
        add("FIRE", `loop-${engine}-${loop}`, `${ENGINE_LABEL[engine]} lazo ${loop}: ${LOOP_STATE_LABEL[condition]}`, () =>
          fireDispatch({ type: "setEngineLoop", engine, loop, state: "normal" }),
        );
    }),
  );
  if (fs.apuLoop !== "normal") add("FIRE", "apu-loop", `APU: ${LOOP_STATE_LABEL[fs.apuLoop]}`, () => fireDispatch({ type: "setApuLoop", state: "normal" }));
  if (fs.wheelWellLoop !== "normal") add("FIRE", "wheel-well", "Fuego en el hueco del tren", () => fireDispatch({ type: "setWheelWellLoop", state: "normal" }));
  Object.entries(fs.smokeDetectors).forEach(([id, condition]) => {
    if (condition !== "normal")
      add("FIRE", `smoke-${id}`, `Detector de humo de bodega ${id}: ${LOOP_STATE_LABEL[condition]}`, () => fireDispatch({ type: "setSmokeDetector", id, state: "normal" }));
  });
  (["A", "B"] as const).forEach((loop) => {
    if (!fs.cargoLoopPowered[loop])
      add("FIRE", `cargo-power-${loop}`, `Lazo de detección de bodega ${loop} sin energía`, () => fireDispatch({ type: "setCargoLoopPowered", loop, powered: true }));
  });
  (Object.keys(fs.lavatories) as (keyof typeof fs.lavatories)[]).forEach((lavatory) => {
    const { smoke, fire: burning } = fs.lavatories[lavatory];
    if (burning) add("FIRE", `lav-fire-${lavatory}`, `Fuego en el cesto del lavatorio ${lavatory}`, () => fireDispatch({ type: "setLavatoryFire", lavatory, fire: false }));
    else if (smoke) add("FIRE", `lav-smoke-${lavatory}`, `Humo en el lavatorio ${lavatory}`, () => fireDispatch({ type: "setLavatorySmoke", lavatory, smoke: false }));
  });

  // Neumático, ECS y anti-ice: estados del contexto neumático, que se sacan con su toggle
  const p = pneumatic;
  Object.entries(p.overheatSensors).forEach(([id, on]) => {
    if (on) add("PNEUMATIC", `wbo-${id}`, `Sensor de sobretemperatura de ducto ${id} (pérdida)`, () => p.toggleOverheatSensor(Number(id)));
  });
  Object.entries(p.bleedTripSensors).forEach(([id, on]) => {
    if (on) add("PNEUMATIC", `bleed-trip-${id}`, `Bleed trip ${id.replace("eng", "ENG ").replace("-", " · ")}`, () => p.toggleBleedTripSensor(id));
  });
  Object.entries(p.packTripSensors).forEach(([id, on]) => {
    if (on) add("ECS", `pack-trip-${id}`, `Sobretemperatura de pack ${id}`, () => p.togglePackTripSensor(id));
  });
  (Object.keys(p.ductOverheat) as (keyof typeof ZONE_LABEL)[]).forEach((zone) => {
    if (p.ductOverheat[zone]) add("ECS", `duct-${zone}`, `Sobretemperatura de ducto · ${ZONE_LABEL[zone]}`, () => p.toggleDuctOverheat(zone));
  });
  // Presurización
  const { state: ps, dispatch: pressDispatch } = pressurization;
  ([1, 2] as const).forEach((controller) => {
    if (ps.controllerFailed[controller])
      add("PRESSURIZATION", `controller-${controller}`, `Controlador de presión de cabina ${controller} fallado`, () =>
        pressDispatch({ type: "setControllerFailed", controller, failed: false }),
      );
  });
  if (ps.autoMotorFailed)
    add("PRESSURIZATION", "auto-motor", "Motor automático de la outflow fallado", () => pressDispatch({ type: "setAutoMotorFailed", failed: false }));
  if (ps.outflowJammed) add("PRESSURIZATION", "outflow-jam", "Outflow valve trabada", () => pressDispatch({ type: "setOutflowJammed", jammed: false }));
  if (ps.leak !== "none") add("PRESSURIZATION", "leak", LEAK_LABEL[ps.leak], () => pressDispatch({ type: "setLeak", leak: "none" }));

  (["eng1", "eng2"] as const).forEach((engine) => {
    if (p.cowlOverpressure[engine]) add("ANTI-ICE", `cowl-${engine}`, `Sobrepresión del cowl anti-ice ${ENGINE_LABEL[engine]}`, () => p.setCowlOverpressure(engine, false));
  });
  (["left", "right"] as const).forEach((side) => {
    if (p.wingThermalOvertemp[side])
      add("ANTI-ICE", `wing-${side}`, `Sobretemperatura del anti-ice del ala ${side === "left" ? "izquierda" : "derecha"}`, () => p.setWingThermalOvertemp(side, false));
  });
  (Object.keys(p.windowOverheat) as (keyof typeof WINDOW_LABEL)[]).forEach((window) => {
    if (p.windowOverheat[window]) add("WINDOW / PROBE HEAT", `window-${window}`, `Sobretemperatura de la ventana ${WINDOW_LABEL[window]}`, () => p.toggleWindowOverheat(window));
  });
  (Object.keys(p.probeFailures) as (keyof typeof p.probeFailures)[]).forEach((probe) => {
    if (p.probeFailures[probe]) add("WINDOW / PROBE HEAT", `probe-${probe}`, `Calefacción de la sonda ${probe} fallada`, () => p.setProbeFailure(probe, false));
  });

  return faults;
}
