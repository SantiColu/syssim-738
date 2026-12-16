"use client";

import { createContext, useContext, useState } from "react";

/**
 * Which airplane the simulator shows. "original" is the 737-800 as built;
 * "tp5" (REDISEÑO) swaps in the systems redesigned in Sistemas y equipos de
 * aeronaves (UNLP 2026): the TP5 fuel system (alternative B, four integral
 * tanks) and the TP6 cabin pressurization (single differential pressure
 * limit, DIFF PRESS and CABIN RATE cautions, voice warning, inhibition by
 * flight phase, relief valves under the nose). Every other system is the same
 * in both.
 */
export type AircraftVariant = "original" | "tp5";

export const AIRCRAFT_VARIANTS: { id: AircraftVariant; label: string; description: string }[] = [
  { id: "original", label: "ORIGINAL", description: "737-800 de serie: tanques 1, 2 y central" },
  {
    id: "tp5",
    label: "REDISEÑO",
    description:
      "Rediseños del TP5 (combustible, alternativa B: 2 tanques interiores de alimentación y 2 exteriores de transferencia) y del TP6 (presurización)",
  },
];

type AircraftVariantValue = {
  variant: AircraftVariant;
  setVariant: (variant: AircraftVariant) => void;
};

const AircraftVariantContext = createContext<AircraftVariantValue | null>(null);

export function AircraftVariantProvider({ children }: { children: React.ReactNode }) {
  const [variant, setVariant] = useState<AircraftVariant>("original");
  return (
    <AircraftVariantContext.Provider value={{ variant, setVariant }}>{children}</AircraftVariantContext.Provider>
  );
}

const fallbackValue: AircraftVariantValue = { variant: "original", setVariant: () => {} };

export function useAircraftVariant(): AircraftVariantValue {
  return useContext(AircraftVariantContext) ?? fallbackValue;
}
