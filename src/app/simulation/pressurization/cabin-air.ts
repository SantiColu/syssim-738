// Física del aire de cabina, con las mismas ecuaciones y valores que el
// cálculo del área de la válvula de descarga del TP6 (sección 2.4,
// scripts/area_outflow.m): cabina isotérmica de volumen fijo, atmósfera ISA y
// orificio compresible (Kurokawa, de Andrade y Zaparoli) para la outflow, las
// fugas y las válvulas de alivio.

export const PSI_PA = 6894.757;
const FT_M = 0.3048;
const GAMMA = 1.4;
const GAS_CONSTANT = 287.05;
const GRAVITY = 9.81;

/** Volumen presurizado [m³] (TP6, volumen_cabina.m). */
export const CABIN_VOLUME_M3 = 330;
/** Temperatura de la cabina, isotérmica [K]. */
export const CABIN_TEMP_K = 24 + 273.15;

// ---------------------------------------------------------------------------
// Atmósfera estándar

const P0 = 101325;
const T0 = 288.15;
const LAPSE = 0.0065;
const TROPOPAUSE_M = 11000;
const ISA_EXP = GRAVITY / (GAS_CONSTANT * LAPSE);
const P_TROPOPAUSE = P0 * (1 - (LAPSE * TROPOPAUSE_M) / T0) ** ISA_EXP;
const T_TROPOPAUSE = T0 - LAPSE * TROPOPAUSE_M;

/** Presión ISA [Pa] a una altitud de presión [ft]. */
export function isaPressurePa(altitudeFt: number): number {
  const h = altitudeFt * FT_M;
  if (h <= TROPOPAUSE_M) return P0 * (1 - (LAPSE * h) / T0) ** ISA_EXP;
  return P_TROPOPAUSE * Math.exp((-GRAVITY * (h - TROPOPAUSE_M)) / (GAS_CONSTANT * T_TROPOPAUSE));
}

/** Altitud de presión ISA [ft] de una presión [Pa]. */
export function isaAltitudeFt(pressurePa: number): number {
  const h =
    pressurePa >= P_TROPOPAUSE
      ? (T0 / LAPSE) * (1 - (pressurePa / P0) ** (1 / ISA_EXP))
      : TROPOPAUSE_M - ((GAS_CONSTANT * T_TROPOPAUSE) / GRAVITY) * Math.log(pressurePa / P_TROPOPAUSE);
  return h / FT_M;
}

// ---------------------------------------------------------------------------
// Orificio compresible

const RP_CRITICAL = (2 / (GAMMA + 1)) ** (GAMMA / (GAMMA - 1));
const zFactor = (rp: number) => {
  const r = Math.max(rp, RP_CRITICAL); // flujo bloqueado por debajo del crítico
  return r ** (2 / GAMMA) - r ** ((GAMMA + 1) / GAMMA);
};

/**
 * Caudal por unidad de área efectiva C·A [kg/s/m²] desde un recinto a
 * `upstreamPa` (y a la temperatura de la cabina) hacia `downstreamPa`.
 */
export function flowPerArea(upstreamPa: number, downstreamPa: number): number {
  if (upstreamPa <= downstreamPa) return 0;
  const rho = upstreamPa / (GAS_CONSTANT * CABIN_TEMP_K);
  return Math.sqrt(((2 * GAMMA) / (GAMMA - 1)) * rho * upstreamPa * zFactor(downstreamPa / upstreamPa));
}

/**
 * Caudal neto que sale de la cabina por un orificio de área efectiva
 * `areaM2` [kg/s]; negativo si entra aire de afuera.
 */
export function orificeOutflow(areaM2: number, cabinPa: number, outsidePa: number): number {
  if (areaM2 <= 0) return 0;
  return cabinPa >= outsidePa
    ? areaM2 * flowPerArea(cabinPa, outsidePa)
    : -areaM2 * flowPerArea(outsidePa, cabinPa);
}

/** Pa/s de presión de cabina por kg/s de caudal neto que entra (cabina isotérmica). */
export const PA_PER_KG = (GAS_CONSTANT * CABIN_TEMP_K) / CABIN_VOLUME_M3;

/** Velocidad vertical de cabina [ft/min] para un cambio de presión [Pa/s]. */
export function cabinRateFpm(cabinPa: number, dpdtPaS: number): number {
  const rho = cabinPa / (GAS_CONSTANT * CABIN_TEMP_K);
  return (-dpdtPaS / (rho * GRAVITY) / FT_M) * 60;
}

/**
 * Presión de cabina después de `dt` segundos, con Euler implícito: la salida
 * se evalúa en la presión final, lo que mantiene estable el paso aun con la
 * válvula abierta en tierra, donde el caudal cambia mucho con poca presión
 * diferencial. `outflow(p)` es el caudal que sale por todos los orificios a la
 * presión de cabina `p` (creciente con `p`).
 */
export function stepCabinPressure(
  cabinPa: number,
  outsidePa: number,
  inflowKgS: number,
  outflow: (cabinPa: number) => number,
  dt: number,
): number {
  const residual = (p: number) => p - cabinPa - dt * PA_PER_KG * (inflowKgS - outflow(p));
  let low = Math.min(cabinPa, outsidePa);
  let high = Math.max(cabinPa, outsidePa) + dt * PA_PER_KG * inflowKgS + 1;
  for (let i = 0; i < 60 && high - low > 1e-3; i++) {
    const mid = (low + high) / 2;
    if (residual(mid) > 0) high = mid;
    else low = mid;
  }
  return (low + high) / 2;
}
