"use client";

import { useSyncExternalStore } from "react";
import { flightPhaseInfo, stepFlightPhase, type FlightPhase } from "./flight-phase";

// Shared by the flight profile strip and every system whose logic depends on
// the flight phase. Starts at the gate, matching the ground-only logic that
// existed before.
let phase: FlightPhase = "GATE";
const listeners = new Set<() => void>();
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};
const setPhase = (next: FlightPhase) => {
  if (next === phase) return;
  phase = next;
  listeners.forEach((listener) => listener());
};

export function useFlightPhase() {
  const current = useSyncExternalStore(
    subscribe,
    () => phase,
    () => phase,
  );
  return {
    phase: current,
    info: flightPhaseInfo(current),
    setPhase,
    step: (direction: -1 | 1) => setPhase(stepFlightPhase(phase, direction)),
  };
}
