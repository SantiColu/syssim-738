// Design tokens de la vista en planta: un solo lenguaje visual para todos los
// sistemas (PNEUMATIC, ECS, FIRE, FUEL) y para las dos versiones del avión.
// El grosor de una línea depende de su función, no del sistema que la dibuja.

export type LineTier = "major" | "minor" | "fine";

/**
 * Jerarquía de líneas. `core` es el trazo visible; `casing` es el trazo del
 * color de fondo que va debajo y separa la línea de lo que cruza.
 * - major: ductos de bleed y ECS, manifold de combustible, alimentación a motores.
 * - minor: ramales de combustible, APU, reabastecimiento, cañerías de agente.
 * - fine: venteos, eyectores, loops de detección, cableado y service lines.
 */
export const LINE: Record<LineTier, { core: number; casing: number }> = {
  major: { core: 0.7, casing: 1.7 },
  minor: { core: 0.45, casing: 1.15 },
  fine: { core: 0.3, casing: 0.9 },
};

/** Escala de los símbolos de válvula, común a todas las capas. */
export const VALVE_SCALE = 0.525;


/**
 * Vane angle of a modulating valve (deg from the duct axis): across the duct
 * when closed, along it when fully open. Without an opening it shows the
 * usual partly open vane.
 */
export function modulatingVaneAngle(open: boolean, opening?: number): number {
  if (!open) return 90;
  if (opening === undefined) return 35;
  return Math.round(90 * (1 - Math.max(0, Math.min(1, opening))));
}
