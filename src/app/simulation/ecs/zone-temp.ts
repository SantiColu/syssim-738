import type { TrimZone } from "../pneumatic/runtime-state";

export interface DuctOverheatSensorDefinition {
  zone: TrimZone;
  name: string;
  /** Zone temperature selector whose ZONE TEMP light it drives. */
  light: "CONT CAB" | "FWD CAB" | "AFT CAB";
}

/**
 * Duct overheat sensors downstream of the packs and the mix manifold, one per
 * zone (FCOM 2.30: "An overheat condition causes the appropriate trim air
 * modulating valve to close and the ZONE TEMP light to illuminate").
 */
export const DUCT_OVERHEAT_SENSORS: DuctOverheatSensorDefinition[] = [
  { zone: "flightDeck", name: "Ducto de suministro del flight deck", light: "CONT CAB" },
  { zone: "fwdCab", name: "Ducto de techo del riser delantero (FWD CAB)", light: "FWD CAB" },
  { zone: "aftCab", name: "Ducto de techo de los risers traseros (AFT CAB)", light: "AFT CAB" },
];

export const INITIAL_DUCT_OVERHEAT: Record<TrimZone, boolean> = {
  flightDeck: false,
  fwdCab: false,
  aftCab: false,
};

/** Zone temperature selector travel (deg): OFF at the CCW stop, AUTO at 0. */
export const ZONE_TEMP_MIN_ANGLE = -140;
export const ZONE_TEMP_MAX_ANGLE = 120;
/** Por debajo de este ángulo el selector está en el detent OFF. */
const ZONE_TEMP_OFF_ANGLE = -130;

export const INITIAL_ZONE_TEMP_ANGLES: Record<TrimZone, number> = {
  flightDeck: 0,
  fwdCab: 0,
  aftCab: 0,
};

export function isZoneTempOff(angle: number): boolean {
  return angle <= ZONE_TEMP_OFF_ANGLE;
}

/**
 * A zone's trim air modulating valve opens only if selected open, its duct is
 * not overheated and its zone temperature selector is not OFF (FCOM 2.30:
 * "OFF – closes the associated trim air modulating valve").
 */
export function isTrimValveOpen(selectedOpen: boolean, ductOverheat: boolean, selectorOff = false): boolean {
  return selectedOpen && !ductOverheat && !selectorOff;
}
