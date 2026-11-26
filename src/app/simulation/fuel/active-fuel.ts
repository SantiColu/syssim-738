"use client";

import { useMemo } from "react";
import { useAircraftVariant, type AircraftVariant } from "../aircraft/aircraft-variant";
import type { EngineId } from "../fire/fire-protection";
import { FUEL_TP5_TIME_SCALES, useFuelTp5 } from "../fuel-tp5/fuel-tp5-context";
import { engineStartBlocked as engineStartBlockedTp5, fuelTp5Cautions } from "../fuel-tp5/fuel-system-tp5";
import { FUEL_TIME_SCALES, useFuel } from "./fuel-context";
import { engineStartBlocked, fuelCautions, type FuelCaution, type StartLeverPosition } from "./fuel-system";

/** Acciones que entienden los dos sistemas de combustible, con la misma forma. */
export type CommonFuelAction =
  | { type: "setStartLever"; engine: EngineId; position: StartLeverPosition }
  | { type: "startEngine"; engine: EngineId }
  | { type: "stopEngine"; engine: EngineId }
  | { type: "startApu" }
  | { type: "stopApu" }
  | { type: "setFuelTruck"; connected: boolean };

/**
 * Lo que los demás sistemas necesitan del combustible, sea el del avión
 * original o el del TP5: motores y APU andando (el combustible es su dueño),
 * start levers, válvulas que cierra el fuego y cautions para MASTER CAUTION.
 */
export interface ActiveFuel {
  variant: AircraftVariant;
  running: Record<EngineId | "apu", boolean>;
  startLevers: Record<EngineId, StartLeverPosition>;
  dispatch: (action: CommonFuelAction) => void;
  /** Por qué no arrancaría el motor, o null. */
  engineStartBlocked: (engine: EngineId) => string | null;
  apuFuelCut: string | null;
  sparValveOpen: Record<EngineId, boolean>;
  engineValveOpen: Record<EngineId, boolean>;
  apuValveOpen: boolean;
  /** El NGS está funcionando: abre su válvula de sangrado en la red neumática. */
  ngsOperating: boolean;
  cautions: FuelCaution[];
  fuelTruckConnected: boolean;
  timeScale: number;
  timeScales: readonly number[];
  setTimeScale: (scale: number) => void;
}

export function useActiveFuel(): ActiveFuel {
  const { variant } = useAircraftVariant();
  const original = useFuel();
  const tp5 = useFuelTp5();
  const originalCautions = useMemo(() => fuelCautions(original.state), [original.state]);
  const tp5Cautions = useMemo(() => fuelTp5Cautions(tp5.state), [tp5.state]);

  if (variant === "tp5") {
    const { state, indications } = tp5;
    return {
      variant,
      running: state.running,
      startLevers: state.startLevers,
      dispatch: tp5.dispatch,
      engineStartBlocked: (engine) => engineStartBlockedTp5(state, engine),
      apuFuelCut: indications.apu.fuelCut,
      sparValveOpen: { eng1: state.valveOpen.spar1, eng2: state.valveOpen.spar2 },
      engineValveOpen: { eng1: indications.engines.eng1.engineValveOpen, eng2: indications.engines.eng2.engineValveOpen },
      apuValveOpen: state.valveOpen.apu,
      ngsOperating: indications.ngs.operating,
      cautions: tp5Cautions,
      fuelTruckConnected: state.fuelTruckConnected,
      timeScale: tp5.timeScale,
      timeScales: FUEL_TP5_TIME_SCALES,
      setTimeScale: (scale) => tp5.setTimeScale(scale as (typeof FUEL_TP5_TIME_SCALES)[number]),
    };
  }

  const { state, indications } = original;
  return {
    variant,
    running: state.running,
    startLevers: state.startLevers,
    dispatch: original.dispatch,
    engineStartBlocked: (engine) => engineStartBlocked(state, engine),
    apuFuelCut: indications.apu.fuelCut,
    sparValveOpen: { eng1: state.valveOpen.spar1, eng2: state.valveOpen.spar2 },
    engineValveOpen: { eng1: indications.engines.eng1.engineValveOpen, eng2: indications.engines.eng2.engineValveOpen },
    apuValveOpen: state.valveOpen.apu,
    ngsOperating: indications.ngs.operating,
    cautions: originalCautions,
    fuelTruckConnected: state.fuelTruckConnected,
    timeScale: original.timeScale,
    timeScales: FUEL_TIME_SCALES,
    setTimeScale: (scale) => original.setTimeScale(scale as (typeof FUEL_TIME_SCALES)[number]),
  };
}
