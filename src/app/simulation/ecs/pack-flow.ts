import type { PackPosition } from "../pneumatic/runtime-state";

/** Caudal que regula la pack valve (flow control and shutoff valve). */
export type PackFlow = "OFF" | "NORMAL" | "HIGH";

/**
 * Apertura de la pack valve para cada caudal (0 cerrada, 1 totalmente abierta).
 * Sólo ilustrativa: la red resuelve presión y temperatura, no caudal másico.
 */
export const PACK_VALVE_OPENING: Record<Exclude<PackFlow, "OFF">, number> = {
  NORMAL: 0.6,
  HIGH: 1,
};

export interface PackFlowInputs {
  switchPosition: PackPosition;
  /** Pack valve open: PACK switch not OFF and no PACK TRIP OFF. */
  valveOpen: boolean;
  /** The other pack is operating (its valve open). */
  otherPackOperating: boolean;
  onGround: boolean;
  flapsExtended: boolean;
  /** Both engine BLEED air switches OFF and the APU BLEED air switch ON. */
  apuOnlyBleed: boolean;
}

/**
 * Airflow control (FCOM 2.31.2):
 * - HIGH: the pack regulates to high flow.
 * - AUTO: normal flow with both packs operating. With the other pack not
 *   operating it switches to high flow, except on the ground or in flight
 *   with flaps extended (keeps engine power for single engine operation).
 *   With both engine bleeds OFF and the APU bleed ON it switches to high flow
 *   regardless of flaps, air/ground or number of packs.
 * The "APU high air flow" rate (ground, APU bleed ON, PACK in HIGH) is shown
 * as HIGH.
 */
export function packFlow({
  switchPosition,
  valveOpen,
  otherPackOperating,
  onGround,
  flapsExtended,
  apuOnlyBleed,
}: PackFlowInputs): PackFlow {
  if (!valveOpen || switchPosition === "OFF") return "OFF";
  if (switchPosition === "HIGH") return "HIGH";
  if (apuOnlyBleed) return "HIGH";
  if (!otherPackOperating && !onGround && !flapsExtended) return "HIGH";
  return "NORMAL";
}
