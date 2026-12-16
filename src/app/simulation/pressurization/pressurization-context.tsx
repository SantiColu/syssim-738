"use client";

import { createContext, useContext, useEffect, useMemo, useReducer, useState } from "react";
import { useAircraftVariant } from "../aircraft/aircraft-variant";
import { PACK_VALVE_OPENING } from "../ecs/pack-flow";
import { useFlightPhase } from "../flight/flight-phase-store";
import { PNEUMATIC_NODE } from "../pneumatic/main-network";
import { usePneumatic } from "../pneumatic/pneumatic-context";
import {
  INITIAL_PRESSURIZATION_STATE,
  PACK_FLOW_KG_S,
  pressurizationIndications,
  pressurizationReducer,
  type PressurizationAction,
  type PressurizationIndications,
  type PressurizationState,
} from "./pressurization";

const TICK_MS = 200;
export const PRESSURIZATION_TIME_SCALES = [1, 10, 60] as const;
export type PressurizationTimeScale = (typeof PRESSURIZATION_TIME_SCALES)[number];

type PressurizationContextValue = {
  state: PressurizationState;
  indications: PressurizationIndications;
  dispatch: (action: PressurizationAction) => void;
  /** Escala del tiempo de vuelo: el avión y la cabina corren más rápido; el motor manual de la outflow no. */
  timeScale: PressurizationTimeScale;
  setTimeScale: (scale: PressurizationTimeScale) => void;
};

const PressurizationContext = createContext<PressurizationContextValue | null>(null);

/** Caudal de aire que entra a la cabina desde los packs [kg/s]. */
function usePackInflow(): number {
  const { solution, runtimeState } = usePneumatic();
  return (["lPackValve", "rPackValve"] as const).reduce((total, valve) => {
    const id = PNEUMATIC_NODE[valve];
    const supply = solution.nodes[id];
    const accessory = runtimeState.accessories[id];
    const open = accessory?.open ?? false;
    if (!open || !supply?.energized || supply.pressurePsi <= 0) return total;
    const high = (accessory?.opening ?? 0) >= PACK_VALVE_OPENING.HIGH;
    return total + (high ? PACK_FLOW_KG_S.HIGH : PACK_FLOW_KG_S.NORMAL);
  }, 0);
}

/**
 * Presurización de cabina, compartida por los paneles, la capa PRESS, el
 * master caution y el panel de estado. Va dentro de PneumaticProvider, del que
 * toma el caudal de los packs, y por encima de MasterCautionProvider. En la
 * variante REDISEÑO usa el diseño del TP6.
 */
export function PressurizationProvider({ children }: { children: React.ReactNode }) {
  const [state, dispatch] = useReducer(pressurizationReducer, INITIAL_PRESSURIZATION_STATE);
  const [timeScale, setTimeScale] = useState<PressurizationTimeScale>(1);

  // Variante y fase de vuelo, ajustadas durante el render como los otros vínculos entre sistemas
  const { variant } = useAircraftVariant();
  const design = variant === "tp5" ? "redesign" : "original";
  if (design !== state.design) dispatch({ type: "setDesign", design });
  const { phase } = useFlightPhase();
  if (phase !== state.phase) dispatch({ type: "setPhase", phase });

  const inflowKgS = usePackInflow();
  useEffect(() => {
    const timer = setInterval(
      () => dispatch({ type: "tick", seconds: (TICK_MS / 1000) * timeScale, realSeconds: TICK_MS / 1000, inflowKgS }),
      TICK_MS,
    );
    return () => clearInterval(timer);
  }, [timeScale, inflowKgS]);

  const value = useMemo(
    () => ({ state, indications: pressurizationIndications(state), dispatch, timeScale, setTimeScale }),
    [state, timeScale],
  );

  return <PressurizationContext.Provider value={value}>{children}</PressurizationContext.Provider>;
}

const fallbackValue: PressurizationContextValue = {
  state: INITIAL_PRESSURIZATION_STATE,
  indications: pressurizationIndications(INITIAL_PRESSURIZATION_STATE),
  dispatch: () => {},
  timeScale: 1,
  setTimeScale: () => {},
};

export function usePressurization(): PressurizationContextValue {
  return useContext(PressurizationContext) ?? fallbackValue;
}
