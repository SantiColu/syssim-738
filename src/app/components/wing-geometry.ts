// Geometría del cajón alar del 737-800 en el marco de la vista en planta,
// compartida por las capas de combustible (original y TP5). Unidades: metros,
// s = distancia al eje (negativo a la izquierda), c = distancia desde la nariz.
//
// Fuentes (TP5, docs/contexto/09_decisiones.md, decisión 26):
//   - Largueros al 15 % y 65 % de la cuerda local (planta del DXF de Boeing).
//   - El cajón central va de la estación 540 a la 663,75 (3,14 m): el larguero
//     trasero está a 19,02 m de la nariz en el costado del fuselaje, que es la
//     pared delantera del pozo del tren (la capa de la bodega lo pone en STA
//     700 = 19,05 m), y se une a la línea del 65 % en el quiebre del borde de
//     fuga (5,1 m).
//   - Costilla 1 en el costado del fuselaje (1,88 m), costilla 5 en 4,74 m (la
//     que reparte el volumen como el FCOM 12.20.4: 16 273 L el central, 4876 L
//     cada principal), costilla 22 en 14,0 m y 25 en 15,7 m (JCT-0151: los
//     principales van de la 5 a la 22 y los tanques de alivio de la 22 a la 25).

import type { P } from "./plan-view-glyphs";

export const U = 13.3;
export const X = (s: number) => 380 + s * U;
export const Y = (c: number) => 30 + c * U;
const r2 = (n: number) => Math.round(n * 100) / 100;

export const SIDE_OF_BODY = 1.88;
/** Quiebre del borde de fuga: ahí el larguero trasero se une a la línea del 65 %. */
export const TE_KINK = 5.1;
export const RIB5 = 4.74;
export const RIB22 = 14.0;
export const RIB25 = 15.7;
/** Costilla n de la 5 a la 22, con paso uniforme (estimado). */
export const ribAt = (n: number) => RIB5 + ((n - 5) * (RIB22 - RIB5)) / 17;

export const frontSparC = (s: number) => 15.88 + 0.501 * Math.max(Math.abs(s) - SIDE_OF_BODY, 0);
const outboardRearSparC = (s: number) => 18.42 + 0.382 * (s - SIDE_OF_BODY);
const CENTER_REAR_SPAR_C = 19.02;
export function rearSparC(s: number): number {
  const a = Math.max(Math.abs(s), SIDE_OF_BODY);
  if (a >= TE_KINK) return outboardRearSparC(a);
  return CENTER_REAR_SPAR_C + ((outboardRearSparC(TE_KINK) - CENTER_REAR_SPAR_C) * (a - SIDE_OF_BODY)) / (TE_KINK - SIDE_OF_BODY);
}
export const midChordC = (s: number, fraction = 0.5) => frontSparC(s) + fraction * (rearSparC(s) - frontSparC(s));
export const frontSparY = (s: number) => Y(frontSparC(s));
export const rearSparY = (s: number) => Y(rearSparC(s));

/** Punto del ala izquierda a `s` m del eje y `c` m de la nariz. */
export const L = (s: number, c: number): P => [r2(X(-s)), r2(Y(c))];

/** Cajón entre largueros del ala izquierda, de |s0| a |s1|, con los quiebres de los largueros. */
export function wingBox(s0: number, s1: number): P[] {
  const knots = [s0, ...[SIDE_OF_BODY, TE_KINK].filter((k) => s0 < k && k < s1), s1];
  return [...knots.map((k) => L(k, frontSparC(k))), ...[...knots].reverse().map((k) => L(k, rearSparC(k)))];
}

/** Recorrido a `dc` m detrás del larguero delantero, de s0 a s1 (con signo), con el quiebre del costado del fuselaje. */
export function frontSparRoute(s0: number, s1: number, dc: number): P[] {
  const inner = [-SIDE_OF_BODY, SIDE_OF_BODY].filter((k) => Math.min(s0, s1) < k && k < Math.max(s0, s1));
  const knots = [s0, ...(s0 < s1 ? inner : inner.reverse()), s1];
  return knots.map((s) => [r2(X(s)), r2(Y(frontSparC(s) + dc))] as P);
}

/** Recorrido a `dc` m delante del larguero trasero, de s0 a s1 (con signo), con sus quiebres. */
export function rearSparRoute(s0: number, s1: number, dc: number): P[] {
  const inner = [-TE_KINK, -SIDE_OF_BODY, SIDE_OF_BODY, TE_KINK].filter((k) => Math.min(s0, s1) < k && k < Math.max(s0, s1));
  const knots = [s0, ...(s0 < s1 ? inner : inner.reverse()), s1];
  return knots.map((s) => [r2(X(s)), r2(Y(rearSparC(s) - dc))] as P);
}
