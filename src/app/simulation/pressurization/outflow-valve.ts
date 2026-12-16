export type PressurizationMode = "AUTO" | "ALTN" | "MAN";
/** Outflow VALVE switch, spring-loaded to the centre (OFF). */
export type OutflowSwitch = "CLOSE" | "OFF" | "OPEN";

/**
 * Seconds for the outflow valve's full range of motion with the manual motor.
 * The FCOM gives up to 20 s in MAN; shortened here so manual control stays
 * responsive.
 */
export const OUTFLOW_VALVE_FULL_TRAVEL_S = 5;

export interface OutflowValveInputs {
  mode: PressurizationMode;
  switchPosition: OutflowSwitch;
}

/**
 * Where the manual motor drives the outflow valve (0 closed, 1 fully open), or
 * null when it is stopped (FCOM 2.40): only in MAN, while the switch is held,
 * towards that end. In AUTO and ALTN the controllers move the valve with the
 * automatic motor (pressurization.ts).
 */
export function outflowValveTarget({ mode, switchPosition }: OutflowValveInputs): number | null {
  if (mode !== "MAN") return null;
  if (switchPosition === "OPEN") return 1;
  if (switchPosition === "CLOSE") return 0;
  return null;
}

/** Outflow valve position after `dtSeconds` of its manual motor running. */
export function stepOutflowValve(position: number, inputs: OutflowValveInputs, dtSeconds: number): number {
  const target = outflowValveTarget(inputs);
  if (target === null) return position;
  const travel = dtSeconds / OUTFLOW_VALVE_FULL_TRAVEL_S;
  return target > position ? Math.min(target, position + travel) : Math.max(target, position - travel);
}
