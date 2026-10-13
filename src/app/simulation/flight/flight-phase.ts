export type FlightPhase =
  | "GATE"
  | "TAXI_OUT"
  | "TAKEOFF"
  | "CLIMB"
  | "CRUISE"
  | "DESCENT"
  | "APPROACH"
  | "LANDING"
  | "TAXI_IN";

/** Representative cruise altitude for the profile (B737-800 typical). */
export const CRUISE_ALTITUDE_FT = 35000;

export interface FlightPhaseInfo {
  id: FlightPhase;
  label: string;
  shortLabel: string;
  description: string;
  /** Where the airplane sits on the profile, 0 (gate) to 1 (gate at destination). */
  station: number;
  onGround: boolean;
  /** Flaps out of the up position, which keeps the ram doors fully open. */
  flapsExtended: boolean;
}

export const FLIGHT_PHASES: readonly FlightPhaseInfo[] = [
  { id: "GATE", label: "GATE", shortLabel: "GATE", description: "Estacionado en plataforma", station: 0.04, onGround: true, flapsExtended: false },
  { id: "TAXI_OUT", label: "TAXI OUT", shortLabel: "TAXI", description: "Rodaje a cabecera", station: 0.11, onGround: true, flapsExtended: true },
  { id: "TAKEOFF", label: "TAKEOFF", shortLabel: "T/O", description: "Carrera de despegue", station: 0.18, onGround: true, flapsExtended: true },
  { id: "CLIMB", label: "CLIMB", shortLabel: "CLB", description: "Ascenso con flaps arriba", station: 0.32, onGround: false, flapsExtended: false },
  { id: "CRUISE", label: "CRUISE", shortLabel: "CRZ", description: "Crucero", station: 0.5, onGround: false, flapsExtended: false },
  { id: "DESCENT", label: "DESCENT", shortLabel: "DES", description: "Descenso", station: 0.69, onGround: false, flapsExtended: false },
  { id: "APPROACH", label: "APPROACH", shortLabel: "APP", description: "Aproximación con flaps extendidos", station: 0.8, onGround: false, flapsExtended: true },
  { id: "LANDING", label: "LANDING", shortLabel: "LDG", description: "Aterrizaje y carrera de frenado", station: 0.88, onGround: true, flapsExtended: true },
  { id: "TAXI_IN", label: "TAXI IN", shortLabel: "TAXI", description: "Rodaje a plataforma", station: 0.95, onGround: true, flapsExtended: false },
];

export function flightPhaseInfo(phase: FlightPhase): FlightPhaseInfo {
  return FLIGHT_PHASES.find((info) => info.id === phase)!;
}

/** Phase whose station is closest to `x`, e.g. where the profile was clicked. */
export function nearestFlightPhase(x: number): FlightPhase {
  return FLIGHT_PHASES.reduce((best, info) =>
    Math.abs(info.station - x) < Math.abs(best.station - x) ? info : best,
  ).id;
}

/** Previous or next phase, stopping at both ends of the flight. */
export function stepFlightPhase(phase: FlightPhase, direction: -1 | 1): FlightPhase {
  const index = FLIGHT_PHASES.findIndex((info) => info.id === phase);
  const next = Math.max(0, Math.min(FLIGHT_PHASES.length - 1, index + direction));
  return FLIGHT_PHASES[next].id;
}

// Profile key points: position along the flight, altitude as a fraction of
// cruise altitude and slope there (altitude fraction per unit of x).
// Hermite interpolation between them; slope jumps at lift-off and touchdown
// are the rotation and the flare.
const APPROACH_SLOPE = -0.12 / 0.1;
const PROFILE_KEYS: readonly { x: number; alt: number; slopeIn: number; slopeOut: number }[] = [
  { x: 0, alt: 0, slopeIn: 0, slopeOut: 0 },
  { x: 0.21, alt: 0, slopeIn: 0, slopeOut: 7 }, // lift-off
  { x: 0.4, alt: 1, slopeIn: 0, slopeOut: 0 }, // top of climb
  { x: 0.6, alt: 1, slopeIn: 0, slopeOut: 0 }, // top of descent
  { x: 0.75, alt: 0.12, slopeIn: APPROACH_SLOPE, slopeOut: APPROACH_SLOPE }, // approach fix
  { x: 0.85, alt: 0, slopeIn: APPROACH_SLOPE, slopeOut: 0 }, // touchdown
  { x: 1, alt: 0, slopeIn: 0, slopeOut: 0 },
];

/** Altitude as a fraction of cruise altitude at position `x` (0..1) of the flight. */
export function profileAltitude(x: number): number {
  const clamped = Math.max(0, Math.min(1, x));
  const end = PROFILE_KEYS.findIndex((key) => key.x >= clamped);
  if (end <= 0) return PROFILE_KEYS[0].alt;
  const a = PROFILE_KEYS[end - 1];
  const b = PROFILE_KEYS[end];
  const span = b.x - a.x;
  const t = (clamped - a.x) / span;
  const t2 = t * t;
  const t3 = t2 * t;
  return (
    (2 * t3 - 3 * t2 + 1) * a.alt +
    (t3 - 2 * t2 + t) * span * a.slopeOut +
    (-2 * t3 + 3 * t2) * b.alt +
    (t3 - t2) * span * b.slopeIn
  );
}

/** Altitude in feet at position `x` of the flight, rounded to 100 ft. */
export function profileAltitudeFt(x: number): number {
  return Math.round((profileAltitude(x) * CRUISE_ALTITUDE_FT) / 100) * 100;
}
