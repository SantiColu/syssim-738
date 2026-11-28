"use client";

import { createContext, useContext, useEffect, useMemo, useReducer, useState } from "react";
import { useAircraftVariant } from "../aircraft/aircraft-variant";
import { useFire } from "../fire/fire-context";
import { profileAltitudeFt } from "../flight/flight-phase";
import { useFlightPhase } from "../flight/flight-phase-store";
import { fireShutoffInputs } from "../fuel/fuel-system";
import { useSimSettings } from "../sim-settings-store";
import {
  fuelSystemTp5Reducer,
  fuelTp5Flowing,
  getFuelTp5Indications,
  INITIAL_FUEL_SYSTEM_TP5,
  MOTOR_VALVE_TRAVEL_MS,
  TP5_MOTOR_VALVES,
  valveDisagrees,
  type FuelSystemTp5Action,
  type FuelSystemTp5State,
  type FuelTp5Indications,
  type Tp5MotorValveId,
} from "./fuel-system-tp5";

/**
 * Tiempo simulado por segundo real. Con ×300 un crucero de 15 min dura 3 s:
 * sirve para ver la transferencia sin esperar.
 */
export const FUEL_TP5_TIME_SCALES = [1, 10, 60, 300] as const;
export type FuelTp5TimeScale = (typeof FUEL_TP5_TIME_SCALES)[number];

const TICK_MS = 250;

export interface FuelTp5ContextValue {
  state: FuelSystemTp5State;
  indications: FuelTp5Indications;
  dispatch: (action: FuelSystemTp5Action) => void;
  timeScale: FuelTp5TimeScale;
  setTimeScale: (scale: FuelTp5TimeScale) => void;
}

/** Cronometra el recorrido de cada válvula motorizada, como el contexto del original. */
function useValveTravel(state: FuelSystemTp5State, dispatch: (action: FuelSystemTp5Action) => void) {
  const moving = TP5_MOTOR_VALVES.filter((valve) => valveDisagrees(state, valve) && !state.valveStuck[valve]);
  const key = moving.map((valve) => `${valve}:${!state.valveOpen[valve]}`).join("|");
  // Sin recorrido (ajuste VALVE TRAVEL apagado) las válvulas llegan al instante
  const { valveTravel } = useSimSettings();
  useEffect(() => {
    if (!key) return;
    const valves = key.split("|").map((entry) => entry.split(":")[0] as Tp5MotorValveId);
    const timers = valves.map((valve) =>
      setTimeout(
        () => dispatch({ type: "completeValveTravel", valve }),
        valveTravel ? MOTOR_VALVE_TRAVEL_MS : 0,
      ),
    );
    return () => timers.forEach(clearTimeout);
  }, [key, valveTravel, dispatch]);
}

const FuelTp5Context = createContext<FuelTp5ContextValue | null>(null);

/**
 * Estado del sistema de combustible del TP5. Está montado siempre, al lado
 * del original, así cada avión conserva su estado al cambiar de versión; el
 * tiempo sólo corre en la versión que se está mostrando.
 */
export function FuelTp5Provider({ children }: { children: React.ReactNode }) {
  const [state, dispatch] = useReducer(fuelSystemTp5Reducer, INITIAL_FUEL_SYSTEM_TP5);
  const [timeScale, setTimeScale] = useState<FuelTp5TimeScale>(1);
  const { variant } = useAircraftVariant();
  const active = variant === "tp5";

  // Fire switches, ajustados durante el render como los otros vínculos entre sistemas
  const { state: fireState, indications: fire } = useFire();
  const fireInputs = fireShutoffInputs(fire);
  if (JSON.stringify(fireInputs) !== JSON.stringify(state.fire)) {
    dispatch({ type: "syncFire", fire: fireInputs });
  }
  const smokeDetected =
    Object.values(fire.cargo).some((cargo) => cargo.detection.smoke) ||
    Object.values(fireState.lavatories).some((lavatory) => lavatory.smoke);
  if (smokeDetected !== state.ngsInputs.smokeDetected) {
    dispatch({ type: "setNgsInputs", inputs: { smokeDetected } });
  }

  // Fase de vuelo: consumo de los motores, techo de succión e inhibición de alarmas
  const { phase, info } = useFlightPhase();
  const altitudeFt = profileAltitudeFt(info.station);
  if (state.flightPhase !== phase || state.altitudeFt !== altitudeFt) {
    dispatch({ type: "setFlightCondition", phase, altitudeFt });
  }

  useValveTravel(state, dispatch);

  const flowing = active && fuelTp5Flowing(state);
  useEffect(() => {
    if (!flowing) return;
    const timer = setInterval(
      () => dispatch({ type: "tick", seconds: (TICK_MS / 1000) * timeScale }),
      TICK_MS,
    );
    return () => clearInterval(timer);
  }, [flowing, timeScale]);

  const value = useMemo(
    () => ({ state, indications: getFuelTp5Indications(state), dispatch, timeScale, setTimeScale }),
    [state, timeScale],
  );

  return <FuelTp5Context.Provider value={value}>{children}</FuelTp5Context.Provider>;
}

const fallbackValue: FuelTp5ContextValue = {
  state: INITIAL_FUEL_SYSTEM_TP5,
  indications: getFuelTp5Indications(INITIAL_FUEL_SYSTEM_TP5),
  dispatch: () => {},
  timeScale: 1,
  setTimeScale: () => {},
};

export function useFuelTp5(): FuelTp5ContextValue {
  return useContext(FuelTp5Context) ?? fallbackValue;
}
