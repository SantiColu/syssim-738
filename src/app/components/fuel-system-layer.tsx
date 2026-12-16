"use client";

// Fuel system (FCOM 12.20) in the plan view, in the same visual language as
// the pneumatic network and the fire protection layer. Geometry: wing box
// between the spars, rib 5 / 22 / 25 tank limits and the center section rear
// spar on the wheel well wall (./wing-geometry, measured in the TP5),
// equipment locations from the NG maintenance course (JCT-0151) and the FCOM
// schematic 12.20.5:
//   - main tanks: FWD pump on the front spar, AFT pump on the rear spar, the
//     engine bypass (suction) valve, rib 8 baffle check valves
//   - center tank: L and R pumps and two water scavenge ejectors on the rear
//     spar (front wall of the main wheel well), crossfeed valve on the rear
//     spar next to the right side of body
//   - spar valves on the front spar outboard of each strut, engine fuel
//     shutoff valve and fuel filter on the engine
//   - APU line from tank No. 1 (left manifold, APU bypass valve) through the
//     center tank to the APU fuel shutoff valve (center section rear spar,
//     left wheel well) and on to the tailcone
//   - scavenge jet pump on the left front spar at rib 5, driven by the No. 1
//     FWD pump; one water scavenge ejector per main tank on the rear spar
//   - sump drains, measuring sticks and FQIS tank units (illustrative)
//   - fueling station under the right wing leading edge (receptacle, fueling
//     valves, diffuser to tank No. 2) and the manual defueling valve outboard
//     of engine No. 2
//   - vents to the surge tanks and the NACA scoops, NGS in the pack bay
// Line routes between documented ends are illustrative. Everything here reads
// and writes the fuel context only.

import { createContext, useContext, useEffect, useState, type ReactNode, type RefObject } from "react";
import { createPortal } from "react-dom";
import { useFuel } from "../simulation/fuel/fuel-context";
import { MAIN_PNEUMATIC_SYSTEM, PNEUMATIC_NODE } from "../simulation/pneumatic/main-network";
import { usePneumatic } from "../simulation/pneumatic/pneumatic-context";
import { getTemperatureColor } from "../simulation/pneumatic/types";
import {
  ENGINE_SIDE,
  PUMPS,
  type FuelIndications,
  type FuelSystemState,
  TANK_CAPACITY_KG,
  type CenterPumpId,
  type FeedKind,
  type FeedSide,
  type MotorValveId,
  type NgsStatus,
  type PumpId,
  type TankId,
} from "../simulation/fuel/fuel-system";
import type { EngineId } from "../simulation/fire/fire-protection";
import { FuelingPanel, FUELING_PANEL_SIZE, NgsIndicator, NGS_INDICATOR_SIZE } from "./aircraft-panels";
import {
  AMBER,
  RED,
  controlProps,
  mirrorX,
  FlowDashes,
  ShutoffValve,
  TinyLabel,
  toPath,
  type P,
} from "./plan-view-glyphs";
import { PlanViewPopover, type PlanView } from "./plan-view-popover";
import { LINE, type LineTier } from "./plan-view-style";
import { useLineFront } from "./line-front";
import { FrontOverlay } from "./pressure-front";
import {
  frontSparC,
  frontSparY,
  midChordC,
  RIB22,
  RIB25,
  RIB5,
  rearSparRoute,
  rearSparY,
  TE_KINK,
  ribAt,
  SIDE_OF_BODY,
  U,
  wingBox,
  X,
  Y,
} from "./wing-geometry";

// ---------------------------------------------------------------------------
// Geometry (metres: s = distance from the centerline, c = aft of the nose).
// Spars and ribs come from ./wing-geometry, shared with the TP5 layer.
//
// Lines along the wing run in bands parallel to the front spar, so they never
// overlap: vent channels just behind the spar, the refuel gallery behind
// them and the engine feed manifold behind the gallery. The manifold only
// crosses the gallery, square, on its way to the spar valve, and the engine
// line runs inside the leading edge to the strut.

const RIB8 = ribAt(8);
/** Left side geometry, mirrored for the right side. */
const onSide = (side: FeedSide, [x, y]: P): P => (side === "left" ? [x, y] : [mirrorX(x), y]);
const r2 = (n: number) => Math.round(n * 100) / 100;
const pt = (x: number, y: number): P => [r2(x), r2(y)];
/** Left wing point `dc` m behind the front spar at |s|. */
const behindFrontSpar = (s: number, dc: number): P => pt(X(-s), Y(frontSparC(s) + dc));

const TANK_SHAPES: Record<TankId, P[]> = {
  tank1: wingBox(RIB5, RIB22),
  tank2: wingBox(RIB5, RIB22).map(([x, y]) => pt(mirrorX(x), y)),
  center: (() => {
    const knots = [-RIB5, -SIDE_OF_BODY, SIDE_OF_BODY, RIB5];
    return [
      ...knots.map((s) => pt(X(s), frontSparY(s))),
      ...[...knots].reverse().map((s) => pt(X(s), rearSparY(s))),
    ];
  })(),
};
const SURGE_SHAPE = wingBox(RIB22, RIB25);
/** Surge tank label: outboard of the vent line to the NACA scoop, midway between the spars. */
const SURGE_LABEL_S = 15.2;
const surgeLabelAt = (side: FeedSide): P =>
  onSide(side, pt(X(-SURGE_LABEL_S), (frontSparY(SURGE_LABEL_S) + rearSparY(SURGE_LABEL_S)) / 2));

// Bands behind the front spar (m)
/** Vent channels: the center tank one right behind the spar, the main tank one behind it. */
const VENT_DC = 0.05;
const MAIN_VENT_DC = 0.14;
/**
 * Manifold: en el central, a 0,55 m del larguero; en el ala, a 0,8 m para
 * dejar lugar a la bomba FWD entre la galería y el manifold. Entre los dos
 * va en diagonal recta (ver `LEFT.wingStart` y `LEFT.centerKnee`).
 */
const manifoldDc = (s: number) => {
  const a = Math.abs(s);
  return a <= 2.4 ? 0.55 : a >= 2.8 ? 0.8 : 0.55 + ((a - 2.4) / 0.4) * 0.25;
};
/** Refuel gallery: closer to the spar over the center tank, to pass forward of the NGS outlet. */
const galleryDc = (s: number) => {
  const a = Math.abs(s);
  return a <= 2.4 ? 0.06 : a >= 2.8 ? 0.25 : 0.06 + ((a - 2.4) / 0.4) * 0.19;
};
/** Refuel gallery point at signed `s`. */
const galleryAt = (s: number): P => pt(X(s), Y(frontSparC(s) + galleryDc(s)));
/** Refuel gallery from s0 to s1 (signed), with its bends. */
function gallerySegment(s0: number, s1: number): P[] {
  const bends = [-2.8, -2.4, -SIDE_OF_BODY, SIDE_OF_BODY, 2.4, 2.8].filter((k) => Math.min(s0, s1) < k && k < Math.max(s0, s1));
  return [s0, ...(s0 < s1 ? bends : bends.reverse()), s1].map(galleryAt);
}

// Engine feed manifold: in each wing along the front spar band, from the
// spar valve to the side of body, where it follows the spar bend into the
// center tank and drops straight aft, in line with its center pump, to the
// crossfeed line that joins both sides just forward of the rear spar
const manifoldAt = (s: number): P => behindFrontSpar(s, manifoldDc(s));
/**
 * Stations along the wing manifold (|s|, m). The main tank pumps are just
 * outboard of rib 5 (JCT-0151, b737.org.uk pump locations): FWD by the front
 * spar, AFT on the rear spar; the APU tap (left) and the defueling valve
 * (right) between them; the spar valve outboard of the strut.
 */
const STA = { fwd: 5.0, tap: 5.3, bypass: 5.6, aft: 5.82, bandEnd: 6.0, spar: 6.2 };
/**
 * Las bombas de los principales van montadas en el larguero (la FWD se ve
 * detrás de los Krueger flaps y la AFT desde el hueco del tren; video "737
 * Fuel", C. Brady, 31:30). En planta se dibujan dentro del tanque, lo más cerca
 * del larguero que dejan las franjas de cañerías: la AFT pegada al larguero
 * trasero y la FWD entre la galería de carga y el manifold, con la check valve
 * integrada en la salida de la carcasa porque no queda lugar para el símbolo.
 */
const FWD_PUMP_DC = 0.45;
/** Distancia de la AFT por delante del larguero trasero, en unidades del plano. */
const AFT_PUMP_AHEAD = 1.9;
/** Center pumps right on the rear spar (wheel well wall), with room for their check valves below the crossfeed line. */
const CENTER_PUMP_Y = r2(rearSparY(0) - 1.6);
/**
 * Crossfeed line: one straight run across the center tank between the drops
 * from both wings; the center pumps tee into it from aft and the valve is on
 * the right side of the center tank, reached from the right wheel well
 * (JCT-0151 28-22).
 */
const CROSSFEED_Y = r2(rearSparY(0) - 8.5);
const LEFT = {
  /** End of the manifold band: from there a short run outboard and a square turn up to the spar valve. */
  manifoldEnd: manifoldAt(STA.bandEnd),
  /** Spar valve just forward of the front spar, outboard of the strut. */
  sparValve: behindFrontSpar(STA.spar, -0.25),
  fwdPump: behindFrontSpar(STA.fwd, FWD_PUMP_DC),
  aftPump: pt(X(-STA.aft), rearSparY(STA.aft) - AFT_PUMP_AHEAD),
  bypassPort: behindFrontSpar(STA.bypass, 1.45),
  bypassCheck: behindFrontSpar(STA.bypass, 1.12),
  ctrPump: pt(X(-1.15), CENTER_PUMP_Y),
  /** Bend at the side of body, and the turn aft above the center pump. */
  /**
   * El manifold pasa del ala al central en un solo tramo recto: de la franja
   * del ala (a 3 m) al codo del central, justo antes de su bajada.
   */
  wingStart: manifoldAt(3.0),
  centerKnee: manifoldAt(1.45),
  dropTop: manifoldAt(1.15),
  apuTee: manifoldAt(STA.tap),
};
const CROSSFEED_VALVE: P = pt(X(0.75), CROSSFEED_Y);
/** Where each center pump discharge meets the crossfeed line. */
const CROSSFEED_TEE = { left: pt(X(-1.15), CROSSFEED_Y), right: pt(X(1.15), CROSSFEED_Y) };
const PUMP_AT: Record<PumpId, P> = {
  aft1: LEFT.aftPump,
  fwd1: LEFT.fwdPump,
  ctrL: LEFT.ctrPump,
  ctrR: onSide("right", LEFT.ctrPump),
  fwd2: onSide("right", LEFT.fwdPump),
  aft2: onSide("right", LEFT.aftPump),
};
/** Where each pump discharges into the manifold. */
const PUMP_OUTLET: Record<PumpId, P> = {
  aft1: manifoldAt(STA.aft),
  fwd1: manifoldAt(STA.fwd),
  ctrL: CROSSFEED_TEE.left,
  ctrR: CROSSFEED_TEE.right,
  fwd2: onSide("right", manifoldAt(STA.fwd)),
  aft2: onSide("right", manifoldAt(STA.aft)),
};

// Engine supply: spar valve → along the leading edge to the strut → engine
// fuel pump on the accessory gearbox
const ENGINE_FUEL_LINE_X = 309;
const STRUT_S = (380 - ENGINE_FUEL_LINE_X) / U;

// Circuito de combustible dentro del motor (CFM56-7B; video "737 Fuel" de
// C. Brady, 1:33:00, con la foto de la caja de accesorios), el mismo en los dos
// aviones: bomba del motor (etapa LP) → IDG oil cooler → fuel/oil heat
// exchanger → vuelve a la bomba por el filtro (FILTER BYPASS) → etapa HP →
// HMU (con la engine fuel shutoff valve) → transmisor de fuel flow →
// inyectores. El combustible servo de la HMU pasa por el servo fuel heater y
// el sobrante de la HMU vuelve a la bomba. En planta, dentro de los loops de
// detección de fuego (x 302–328, y 217–241) y en el hueco que dejan las otras
// capas: el ducto del cowl anti-ice (x 303), el sensor de sobretemperatura del
// pilón (311, 226), la fila de sangrado (y 236, x 307–320) y los íconos de
// fuego (315,5, 230) y (317, 239,4). Las posiciones son esquemáticas.
const ENG = {
  pump: [ENGINE_FUEL_LINE_X, 239] as P,
  pumpHalf: { w: 1.5, h: 1.5 },
  /** Columna del lazo de enfriamiento (afuera de la línea principal). */
  loopX: 305.4,
  idgY: 233.8,
  fohxY: 230.6,
  loopTopY: 228.4,
  filterY: 232.2,
  /** Columna de la etapa HP a la HMU, y la del bypass de la HMU a la bomba. */
  hpX: 312.8,
  bypassX: 311.6,
  hmuY: 232.2,
  hmuHalf: { w: 1.6, h: 1.9 },
  /** Servo fuel heater, pegado al costado de la HMU. */
  heater: [316, 232.9] as P,
  servoTapY: 234.8,
  ffY: 228.2,
  nozzlesY: 222,
};
/** Entrada a la etapa LP de la bomba del motor: ahí termina la línea que baja por el pilón. */
export const ENGINE_PUMP_INLET: P = [ENGINE_FUEL_LINE_X, ENG.pump[1] + ENG.pumpHalf.h];
/** Engine fuel shutoff valve (dentro de la HMU). */
const ENGINE_VALVE: P = [ENG.hpX, ENG.hmuY + 0.5];
/**
 * Recorrido simplificado bomba → HMU, para la service line de la capa de
 * fuego cuando la de combustible está apagada (pasa por la válvula).
 */
export const ENGINE_CORE_ROUTE: P[] = [ENG.pump, [ENG.hpX, ENG.pump[1]], [ENG.hpX, ENG.ffY]];
const ENGINE_LINE: P[] = [
  LEFT.sparValve,
  pt(ENGINE_FUEL_LINE_X, Y(frontSparC(STRUT_S) - 0.25)),
  ...ENGINE_CORE_ROUTE,
];

/** Spar fuel shutoff valve of an engine, shared with the fire layer. */
export const sparValveAt = (engine: EngineId): P => onSide(ENGINE_SIDE[engine], LEFT.sparValve);
/** Engine fuel shutoff valve of an engine, shared with the fire layer. */
export const engineFuelValveAt = (engine: EngineId): P => onSide(ENGINE_SIDE[engine], ENGINE_VALVE);
/** Spar valve to engine supply line, shared with the fire layer. */
export const engineFuelLine = (engine: EngineId): P[] =>
  ENGINE_LINE.map((p) => onSide(ENGINE_SIDE[engine], p));

// APU: the line starts in main tank No. 1 (left manifold, check valve; the
// APU bypass valve joins it), runs inboard along the rear spar through the
// center tank to the APU fuel shutoff valve on the center section rear spar
// (left wheel well), then aft along the left side of the fuselage with a
// shroud to the tailcone (JCT-0151 28-25)
// Un poco adelante del larguero trasero, para dejar lugar detrás al intercambiador hidráulico
const APU_ROUTE_DC = 0.265;
const APU_SOV_S = 1.6;
/** APU fuel shutoff valve, shared with the fire layer. */
export const APU_FUEL_SHUTOFF_VALVE_AT: P = pt(X(-APU_SOV_S), rearSparY(APU_SOV_S) + 3.5);
const APU_CHECK: P = [LEFT.apuTee[0], LEFT.apuTee[1] + 2.6];
/** APU bypass valve inlet in tank No. 1, just outboard of rib 5: suction feed with no pump pressure. */
const APU_BYPASS_IN: P = pt(X(-4.88), 285.8);
/** From the tank No. 1 tap to the shutoff valve (inside the tanks). */
const APU_TANK_LINE: P[] = [
  LEFT.apuTee,
  // Down to the rear spar band, then a square turn inboard to meet it at the trailing edge kink
  pt(LEFT.apuTee[0], rearSparY(TE_KINK) - APU_ROUTE_DC * U),
  ...rearSparRoute(-TE_KINK, -APU_SOV_S, APU_ROUTE_DC),
  APU_FUEL_SHUTOFF_VALVE_AT,
];
/** APU fuel line from the shutoff valve to the APU, shared with the fire layer. */
export const APU_FUEL_LINE: P[] = [
  APU_FUEL_SHUTOFF_VALVE_AT,
  [APU_FUEL_SHUTOFF_VALVE_AT[0], 294],
  [364, 306],
  [364, 488],
  [375.6, 494.6],
  // The APU card ends the line at the APU compartment, clear of its fire loop
  [375.6, 499.7],
];

// Scavenge jet pump on the left front spar, through rib 5: the motive flow
// from the FWD 1 pump enters through the nozzle (inboard end, center tank
// side), draws center tank fuel in from below and leaves through the diffuser
// (outboard end) into tank No. 1
/** Escala de los eyectores / jet pumps, la misma en los dos aviones. */
export const JET_PUMP_SCALE = 1.3;
/** Medio largo del símbolo en unidades del plano (el trazo mide 6 a escala 0,36). */
export const JET_PUMP_HALF_LENGTH = 3 * 0.36 * JET_PUMP_SCALE;

const JET_PUMP: P = behindFrontSpar(RIB5, 1.45);
const JET_HALF_LENGTH = JET_PUMP_HALF_LENGTH;
const SCAVENGE_INLET: P = pt(X(-3.6), JET_PUMP[1] + 3.1);
const SCAVENGE_SUCTION: P[] = [SCAVENGE_INLET, [JET_PUMP[0] + 0.6, SCAVENGE_INLET[1]], [JET_PUMP[0] + 0.6, JET_PUMP[1] + 0.55]];
const SCAVENGE_MOTIVE: P[] = [
  [LEFT.fwdPump[0] + 1.3, LEFT.fwdPump[1]],
  [JET_PUMP[0] + 3.3, LEFT.fwdPump[1]],
  [JET_PUMP[0] + 3.3, JET_PUMP[1]],
  [JET_PUMP[0] + JET_HALF_LENGTH, JET_PUMP[1]],
];
const SCAVENGE_OUTLET: P = [JET_PUMP[0] - 2.6, JET_PUMP[1]];

// Fueling: single point receptacle under the right wing (D6-58325-7: 19.2 m
// aft of the nose, 7.7 m right of the centerline) on the refuel gallery,
// which runs inside the tanks behind the front spar (the line to tank No. 1
// crosses the center tank, JCT-0151 28-21) with a fueling valve in each tank
// (FCOM 12.20.3); the manual defueling valve joins the right manifold to the
// gallery, operated from its own hatch in the leading edge just inboard of the
// fueling panel (b737.org.uk "Defueling Valve")
/**
 * Estación de carga, la misma en los dos aviones: el receptáculo y el panel
 * de carga lado a lado en la misma bahía (foto "Refuelling Panel" del video),
 * el receptáculo hacia adentro. En el avión están en el intradós del borde de
 * ataque derecho; en el plano se dibujan detrás del larguero, porque
 * delante no hay lugar junto al conducto del anti-ice, pegados a la línea de
 * carga (galería del original y troncal del TP5, ambas a 0,25 m del larguero
 * en el ala). Quedan entre las válvulas de carga del TP5 (7,5 y 8,5 m), uno a cada lado de su costilla de 8 m.
 */
export const RECEPTACLE_S = 7.82;
export const RECEPTACLE: P = pt(X(RECEPTACLE_S), Y(frontSparC(RECEPTACLE_S) + 0.25 + 0.2));
const FUELING_PANEL_S = 8.24;
export const FUELING_PANEL_AT: P = pt(X(FUELING_PANEL_S), Y(frontSparC(FUELING_PANEL_S) + 0.25 + 0.17));
/** El panel se dibuja paralelo al larguero, como su puerta. */
export const FUELING_PANEL_ANGLE = r2((Math.atan(0.501) * 180) / Math.PI);
const GALLERY_NODES: { id: TankId | "defuel" | "receptacle"; s: number }[] = [
  { id: "tank1", s: -4.85 },
  { id: "center", s: 0.85 },
  { id: "defuel", s: 7.2 },
  { id: "receptacle", s: RECEPTACLE_S },
  { id: "tank2", s: 8.5 },
];
const GALLERY_ANGLE = (Math.atan(0.501) * 180) / Math.PI;
/** Fueling valve of each tank and the line from it to the tank outlet. */
const FUELING_VALVE: Record<TankId, { at: P; angle: number; outlet: P[] }> = {
  tank1: { at: galleryAt(-4.85), angle: -GALLERY_ANGLE, outlet: [galleryAt(-4.85), galleryAt(-5.2)] },
  center: {
    at: pt(X(0.85), Y(frontSparC(0.85) + 0.22)),
    angle: 90,
    outlet: [galleryAt(0.85), pt(X(0.85), Y(frontSparC(0.85) + 0.38))],
  },
  tank2: {
    at: pt(X(8.5), Y(frontSparC(8.5) + 0.5)),
    angle: 90,
    outlet: [galleryAt(8.5), pt(X(8.5), Y(midChordC(8.5, 0.5)))],
  },
};
/** Diffuser on the tank No. 2 line, which evens its filling rate with tank No. 1. */
const DIFFUSER: P = pt(X(8.5), Y(midChordC(8.5, 0.5)) - 0.8);
/**
 * Línea de defueling: toda adentro del tanque. Sale del manifold derecho
 * entre las bombas y la spar valve, corre hacia afuera entre el manifold y la
 * galería y entra a la galería justo hacia adentro del receptáculo. La
 * válvula está montada en el larguero delantero: el cuerpo del lado del
 * tanque y la manija del lado seco, en su propia tapa del borde de ataque al
 * lado del panel de carga (foto "Defueling Valve" del video). Así ningún caño
 * de combustible corre por el borde de ataque, junto al conducto del anti-ice.
 */
const DEFUEL_RUN_DC = 0.52;
const DEFUEL_GALLERY_S = 7.2;
const DEFUEL_VALVE_S = 6.9;
/** Tapa de acceso a la manija, en el borde de ataque delante de la válvula. */
const DEFUEL_HATCH_DC = -0.55;
const defuelRunAt = (s: number): P => onSide("right", behindFrontSpar(s, DEFUEL_RUN_DC));
const DEFUEL_LINE: P[] = [
  onSide("right", manifoldAt(STA.tap)),
  defuelRunAt(STA.tap),
  defuelRunAt(DEFUEL_GALLERY_S),
  galleryAt(DEFUEL_GALLERY_S),
];
const DEFUEL_VALVE: P = defuelRunAt(DEFUEL_VALVE_S);
const DEFUEL_HATCH: P = onSide("right", behindFrontSpar(DEFUEL_VALVE_S, DEFUEL_HATCH_DC));

// Vents: tank vent channels under the upper skin to the surge tanks (the
// center tank vents to both), NACA scoop at 14.7 m (D6-58325-7), float valve
// and drain check at rib 22
/** Center tank vent channel: from the center tank to the surge tank of each side. */
function ventRoute(side: FeedSide): P[] {
  return [3.0, RIB5, 8, 12, RIB22 + 0.35].map((k) => onSide(side, behindFrontSpar(k, VENT_DC)));
}
/**
 * Main tank climb vent: channel from the inboard forward corner of the main
 * tank (by rib 5, its high point nose up) to the surge tank. In cruise and
 * descent the main tank vents through the float valve on rib 22 instead
 * (JCT-0151 28-13).
 */
const MAIN_VENT_INLET_S = 5.3;
function mainVentRoute(side: FeedSide): P[] {
  return [MAIN_VENT_INLET_S, 8, 12, RIB22 + 0.35].map((k) => onSide(side, behindFrontSpar(k, MAIN_VENT_DC)));
}
/**
 * Toma NACA y válvula de alivio del surge tank, lado a lado a la misma cuerda
 * (foto del video "Pressure relief valve"): la NACA en su tapa redonda y la
 * válvula hacia adentro, en su tapa ovalada; el drenaje del surge tank, un
 * poco atrás de esa tapa. En el surge tank no hay tapas de inspección.
 */
const SURGE_PANELS_C = 22.78;
const ventScoop = (side: FeedSide) => onSide(side, pt(X(-14.7), Y(SURGE_PANELS_C)));
const RELIEF_S = 14.2;
const ventReliefValve = (side: FeedSide) => onSide(side, pt(X(-RELIEF_S), Y(SURGE_PANELS_C)));
const ventFloatValve = (side: FeedSide) => onSide(side, pt(X(-RIB22), frontSparY(RIB22) + 5));
const surgeDrainCheck = (side: FeedSide) => onSide(side, pt(X(-RIB22), rearSparY(RIB22) - 3));

/**
 * Sensor de temperatura en el tanque 1, montado en el larguero trasero: se ve
 * desde el hueco del tren ("Fuel temperature sensor tank 1", foto del video).
 */
const TEMP_SENSOR: P = pt(X(-6.4), rearSparY(6.4) - 0.9);

// ---------------------------------------------------------------------------
// Equipos de la estructura, los mismos en los dos aviones (video "737 Fuel" de
// C. Brady; posiciones de las fotos, con el lado y la estación estimados donde
// la foto no los muestra)

/** FQPU: bahía electrónica delantera, debajo de la columna de control del comandante. */
const FQPU_AT: P = [372.5, 66.5];
/** Dos inclinómetros (cabeceo y alabeo) en la pared delantera del hueco del tren, junto a un reservorio hidráulico. */
const INCLINOMETERS: { axis: "pitch" | "roll"; at: P }[] = [
  { axis: "pitch", at: [384.6, r2(rearSparY(0) + 2.6)] },
  { axis: "roll", at: [388.6, r2(rearSparY(0) + 2.6)] },
];
/** Punto de puesta a tierra (bonding) para el camión de combustible: dentro del hueco del tren derecho, junto a la rueda. */
const BONDING_POINT: P = [403.2, 300.4];
/** Mástil de drenaje detrás del hueco del tren, a la derecha de la línea del APU. */
const DRAIN_MAST_Y = 308.6;
/**
 * Intercambiadores de calor hidráulicos: en el fondo de cada tanque principal
 * (sistema A en el 1, B en el 2), delante del larguero trasero junto al hueco
 * del tren, por donde pasan las líneas de drenaje de carcasa de las bombas.
 * En el extremo interior, entre la costilla 5 y la línea del APU: es el punto
 * bajo por el diedro, donde con sólo 760 kg (el mínimo para la EMDP en tierra)
 * el intercambiador sigue cubierto. Estación exacta estimada.
 */
const HYD_HX_S = 4.98;
/** Entre la línea del APU y el larguero trasero: sus líneas salen al hueco del tren sin cruzar nada. */
const HYD_HX_Y = r2(rearSparY(HYD_HX_S) - 1.5);
export const hydraulicHeatExchangerAt = (side: FeedSide): P => onSide(side, pt(X(-HYD_HX_S), HYD_HX_Y));
const TEMP_STEPS = [15, 35, 50, -20, -45];

/**
 * Water scavenge ejectors (JCT-0151 28-22): one per main tank and two in the
 * center tank, on the rear spar. Driven by the boost pumps, they pick up water
 * at the low point and discharge it into the pump inlets.
 */
// Tanques principales: en el extremo interno (el punto bajo por el diedro, donde
// va el sump drain), sobre el larguero trasero, entre la línea del APU y la bomba
// AFT; succiona del lado del larguero y descarga directo en la entrada de la bomba
const S_MAIN_EJECTOR = 5.56;
/** Distancia por delante del larguero trasero, en unidades del plano. */
const MAIN_EJECTOR_AHEAD = 2.4;
const WATER_EJECTORS: { id: string; tank: TankId; pumps: PumpId[]; at: P; tap: P; mainTank?: boolean }[] = [
  // tap: toma del caudal motriz sobre la descarga de la bomba (en las centrales, pasando su check valve)
  { id: "tank1", tank: "tank1", pumps: ["fwd1", "aft1"], at: pt(X(-S_MAIN_EJECTOR), rearSparY(S_MAIN_EJECTOR) - MAIN_EJECTOR_AHEAD), mainTank: true, tap: [LEFT.aftPump[0], rearSparY(STA.aft) - 5.5] },
  { id: "ctrL", tank: "center", pumps: ["ctrL"], at: pt(X(-0.25), CENTER_PUMP_Y), tap: [LEFT.ctrPump[0], CROSSFEED_Y + 1.8] },
  { id: "ctrR", tank: "center", pumps: ["ctrR"], at: pt(X(0.25), CENTER_PUMP_Y), tap: onSide("right", [LEFT.ctrPump[0], CROSSFEED_Y + 1.8]) },
  { id: "tank2", tank: "tank2", pumps: ["fwd2", "aft2"], at: pt(X(S_MAIN_EJECTOR), rearSparY(S_MAIN_EJECTOR) - MAIN_EJECTOR_AHEAD), mainTank: true, tap: onSide("right", [LEFT.aftPump[0], rearSparY(STA.aft) - 5.5]) },
];
/**
 * Cañerías de un eyector de agua (mismo dibujo que en el rediseño): motriz
 * desde la descarga de la bomba a la tobera (lado del eje), succión del punto
 * bajo hacia adelante y descarga del difusor hacia afuera.
 */
function waterEjectorLines({ at: [x, y], tap, mainTank = false }: { at: P; tap: P; mainTank?: boolean }) {
  const inboard = x < 380 ? 1 : -1;
  const nozzle = x + inboard * JET_PUMP_HALF_LENGTH;
  const diffuser = x - inboard * JET_PUMP_HALF_LENGTH;
  const bend = nozzle + inboard * 1;
  // En los principales la toma va hacia el larguero trasero y la descarga termina en la bomba AFT
  const suctionPort: P = [x + inboard * 0.4, mainTank ? y + 1.6 : y - 3.7];
  const outletPort: P | null = mainTank ? null : [diffuser - inboard * 2.66, y];
  return {
    motive: [tap, [bend, tap[1]], [bend, y], [nozzle, y]] as P[],
    suction: [suctionPort, [suctionPort[0], y]] as P[],
    suctionPort,
    outlet: [[diffuser, y], outletPort ?? [diffuser - inboard * 0.4, y]] as P[],
    outletPort,
  };
}
/**
 * Sump drain valves (JCT-0151 28-11): at the low point of each tank, on the
 * lower skin. Main tanks just outboard of rib 5, surge tanks outboard of rib
 * 22, center tank near its middle (opened with a rod from a door in the lower
 * fuselage between the air conditioning access doors).
 */
const SUMP_DRAINS: { name: string; at: P }[] = [
  { name: "main tank No. 1, just outboard of rib 5", at: pt(X(-5.0), Y(midChordC(5.0, 0.75))) },
  { name: "main tank No. 2, just outboard of rib 5", at: pt(X(5.0), Y(midChordC(5.0, 0.75))) },
  { name: "center tank, near its middle", at: pt(X(0), Y(midChordC(0, 0.45))) },
  { name: "left surge tank, aft of the pressure relief panel", at: pt(X(-(RELIEF_S - 0.05)), Y(SURGE_PANELS_C + 0.19)) },
  { name: "right surge tank, aft of the pressure relief panel", at: pt(X(RELIEF_S - 0.05), Y(SURGE_PANELS_C + 0.19)) },
];
/**
 * Tapas de inspección del intradós (video "737 Fuel", C. Brady: "Access
 * Panels"): tapas ovaladas en fila a lo largo de toda el ala, que dan acceso a
 * los principales, a los surge tanks y al tramo del tanque central que entra
 * en el ala. Las tres interiores, sobre el tren principal, son resistentes a
 * impactos (piedras o una cubierta que revienta). La cantidad es estimada: una
 * por bahía entre costillas en los principales y tres en el tramo alar del
 * central. En los surge tanks las tapas son las de la toma NACA y de la
 * válvula de alivio (ver `VentScoopGlyph` y `VentReliefValve`).
 */
const ACCESS_DOOR_HALF = { rx: 2.2, ry: 1.15 };
const ACCESS_DOOR_CHORD = 0.5;
const ACCESS_DOOR_STATIONS: { s: number; impactResistant: boolean }[] = [
  ...[0, 1, 2].map((k) => ({ s: SIDE_OF_BODY + ((k + 0.5) * (RIB5 - SIDE_OF_BODY)) / 3, impactResistant: true })),
  ...Array.from({ length: 17 }, (_, k) => ({ s: (ribAt(5 + k) + ribAt(6 + k)) / 2, impactResistant: false })),
];
const accessDoorAt = (s: number): P => pt(X(s), Y(midChordC(Math.abs(s), ACCESS_DOOR_CHORD)));
/** Varilla en el centro de la tapa de inspección más cercana a `s` (foto "Measuring Sticks" del video: sale de la tapa misma). */
function stickAtDoor(s: number): P {
  const door = ACCESS_DOOR_STATIONS.reduce((best, d) => (Math.abs(d.s - Math.abs(s)) < Math.abs(best.s - Math.abs(s)) ? d : best));
  return accessDoorAt(Math.sign(s) * door.s);
}

/**
 * Fuel measuring sticks (FCOM 12.10.8, JCT-0151 28-43): six per main tank
 * (No. 3 to 8, inboard to outboard) and four in the center tank (No. 1 and 2
 * on each side), each one mounted in the middle of a lower skin access door
 * (the "FUEL STICK n" placard is next to it). Spanwise stations estimated;
 * No. 1 is under the fuselage.
 */
const MEASURING_STICKS: { name: string; at: P }[] = [
  { name: "center tank, left No. 1", at: pt(X(-1.6), Y(midChordC(1.6, 0.35))) },
  { name: "center tank, right No. 1", at: pt(X(1.6), Y(midChordC(1.6, 0.35))) },
  { name: "center tank, left No. 2", at: stickAtDoor(-3.4) },
  { name: "center tank, right No. 2", at: stickAtDoor(3.4) },
  ...Array.from({ length: 6 }, (_, i) => 7.0 + i * 1.25).flatMap((s, i) => [
    { name: `main tank No. 1, No. ${i + 3}`, at: stickAtDoor(-s) },
    { name: `main tank No. 2, No. ${i + 3}`, at: stickAtDoor(s) },
  ]),
];
/**
 * Estaciones equiespaciadas de `count` sondas entre `s0` y `s1`, a la fracción
 * de cuerda `chord`. Es el criterio del informe del rediseño
 * (scripts/esquema_sistema.py): repartidas a lo largo de la envergadura de
 * cada tanque, para que midan bien en cualquier actitud.
 */
export function probeStations(count: number, s0: number, s1: number, chord: number): { s: number; chord: number }[] {
  return Array.from({ length: count }, (_, k) => ({ s: s0 + (k * (s1 - s0)) / (count - 1), chord }));
}

/**
 * FQIS tank units (JCT-0151 28-41): twelve per main tank and eight in the
 * center tank (four per side), plus a compensator at each tank low point.
 * Boeing does not publish their positions: they are spread along each tank
 * with the same rule as the redesign (0,4 m from the inner end, 0,6-0,9 m
 * from the outer one).
 */
const FQIS_STATIONS = [
  ...probeStations(4, 0.4, RIB5 - 0.6, 0.45), // central, cada lado
  ...probeStations(12, RIB5 + 0.9, RIB22 - 0.9, 0.75), // principales
];
const FQIS_UNITS: P[] = FQIS_STATIONS.flatMap(({ s, chord }) => [pt(X(-s), Y(midChordC(s, chord))), pt(X(s), Y(midChordC(s, chord)))]);
/** Compensadores en el punto bajo: junto al sump drain de cada principal y uno en el central. */
const FQIS_COMPENSATORS: { name: string; at: P }[] = [
  { name: "tanque 1", at: pt(X(-(RIB5 + 0.5)), Y(midChordC(RIB5 + 0.5, 0.6))) },
  { name: "tanque central", at: pt(X(-0.8), Y(midChordC(0.8, 0.55))) },
  { name: "tanque 2", at: pt(X(RIB5 + 0.5), Y(midChordC(RIB5 + 0.5, 0.6))) },
];

/**
 * NGS (B737NG/47/301): en el ducto de entrada de ram air izquierdo, en la
 * bahía del pack izquierdo, debajo del tanque central. Dos columnas a lo
 * largo, entre la pared del fuselaje y el ducto de alimentación del pack:
 *   - Sangrado (derecha): el ducto sube derecho desde el ducto izquierdo por
 *     el shutoff valve de la red neumática, dobla hacia el eje hasta el ozone
 *     converter, junto al sensor de descarga del pack, y baja por el heat
 *     exchanger (ram air), la overtemperature shutoff valve y el filtro.
 *   - ASM (izquierda): el aire filtrado vuelve hacia adelante y entra por el
 *     extremo trasero del ASM, largo; el NEA sale por el delantero, gira a la
 *     pared y baja por la high flow valve y la check valve al pozo del tren.
 * Los escapes (ram air del intercambiador y aire enriquecido en oxígeno del
 * ASM) salen al ducto de ram air.
 */
const NGS_VALVE_POSITION = MAIN_PNEUMATIC_SYSTEM.layout.nodePositions[PNEUMATIC_NODE.ngsShutoffValve];
/** Fila del ducto de sangrado arriba, justo detrás de la puerta de entrada de ram air (la misma de la red). */
const NGS_TOP_Y = 231.4;
/** Columna del sangrado (ozone converter → filtro), apartada de la línea del motor 1 del TP5, y columna del ASM, en x del plano. */
const NGS_X = 360.4;
const NGS_ASM_X = 357.2;
/** Centro de cada componente, en y del plano. */
const NGS_AT = { ozone: 233.2, hx: 261, otsov: 270.9, filter: 275.4, asm: 268, hfv: 276 };
/** Largo de cada caja a lo largo del flujo. */
const NGS_BOX = { ozone: 1.8, hx: 3, asm: 10 };
const NGS_BOX_WIDTH = 1.4;
const NGS_ASM_WIDTH = 1.6;
const NGS_VALVE_R = 0.65;
/** Del filtro al extremo trasero del ASM: fila por debajo del filtro. */
const NGS_RETURN_Y = 277.4;
/** Fila del NEA al salir del extremo delantero del ASM, hacia la pared. */
const NEA_TOP_Y = 261.9;
/** Salida de NEA de la cadena (extremo delantero del ASM): de acá va hacia la distribución de cada diseño. */
export const NGS_NEA_OUT: P = [NGS_ASM_X, NGS_AT.asm - NGS_BOX.asm / 2];
/**
 * Distribución del NEA en el original: baja por la pared al pozo del tren
 * izquierdo (manguera dieléctrica y arrestallamas), entra al tanque central
 * por un pasamuros del larguero trasero y descarga enseguida por una tobera
 * en la zona trasera del tanque. La tobera queda lejos de la entrada del
 * canal de venteo (adelante, junto al larguero delantero) para que el NEA
 * barra el espacio libre antes de salir por el venteo, en vez de irse
 * directo por él. La ubicación exacta de la tobera es estimada.
 */
const NEA_DOWN_X = 355.6;
/** Check valve de la línea de NEA, pasando la línea del APU. */
export const NGS_NEA_CHECK: P = [NEA_DOWN_X, 283.4];
export const NEA_UP_X = 353;
export const NEA_WELL_Y = 292;
/** Tobera de descarga del NEA, apuntando hacia adelante, justo adentro del larguero trasero. */
export const NEA_NOZZLE: P = [NEA_UP_X, 276.6];
export const NEA_NOZZLE_BASE = 0.6;
/**
 * Tramo común de la línea de NEA, el mismo en los dos aviones: del ASM a la
 * pared, y por ella al pozo del tren izquierdo, por la high flow valve, la
 * check valve, el arrestallamas y la manguera dieléctrica, hasta el pie de la
 * subida al larguero trasero.
 */
export const NEA_WELL_ROUTE: P[] = [
  NGS_NEA_OUT,
  [NGS_ASM_X, NEA_TOP_Y],
  [NEA_DOWN_X, NEA_TOP_Y],
  [NEA_DOWN_X, NEA_WELL_Y],
  [NEA_UP_X, NEA_WELL_Y],
];
const NEA_ARRESTOR: P = [NEA_DOWN_X, 288];
const NEA_HOSE: P = [(NEA_DOWN_X + NEA_UP_X) / 2, NEA_WELL_Y];
const NEA_SPAR_FITTING: P = pt(NEA_UP_X, rearSparY((380 - NEA_UP_X) / U));
/** NGS operability indicator, next to the APU ground control panel (P28). */
export const NGS_INDICATOR_AT: P = [397.6, 296.6];
/**
 * Señal eléctrica del controlador del NGS a su indicador (no es una línea de
 * fluido): sale al costado de la overtemperature shutoff valve, baja por
 * dentro de la bomba central izquierda hasta el pozo del tren y lo cruza
 * derecho hasta el rótulo del indicador (sin pasarle por encima).
 */
const NGS_SIGNAL_X = 362.1;
export const NGS_SIGNAL_ROUTE: P[] = [
  [NGS_X + NGS_VALVE_R + 0.15, NGS_AT.otsov],
  [NGS_SIGNAL_X, NGS_AT.otsov],
  [NGS_SIGNAL_X, NGS_INDICATOR_AT[1]],
  [NGS_INDICATOR_AT[0] - 5.5, NGS_INDICATOR_AT[1]],
];

/** Línea de señal eléctrica, fina y punteada, sin color de fluido. */
export function SignalLine({ points, title }: { points: P[]; title: string }) {
  return (
    <polyline
      points={points.map(([x, y]) => `${x},${y}`).join(" ")}
      fill="none"
      stroke="#a1a1aa"
      strokeOpacity="0.6"
      strokeWidth="0.16"
      strokeDasharray="0.35 0.35"
      strokeLinejoin="round"
    >
      <title>{title}</title>
    </polyline>
  );
}

// Wing sweep at mid chord, for the tank labels
const LABEL_ANGLE = (Math.atan((0.501 + 0.382) / 2) * 180) / Math.PI;
const TANK_LABEL: Record<TankId, { at: P; angle: number; name: string }> = {
  // Al 42 % de la cuerda: deja libre la fila de sondas del FQIS (75 %)
  tank1: { at: pt(X(-10.8), Y(midChordC(10.8, 0.42))), angle: -LABEL_ANGLE, name: "TANK 1" },
  // Corrido a la derecha: a la izquierda baja la línea de NEA
  center: { at: [387, 248.6], angle: 0, name: "CENTER" },
  tank2: { at: pt(X(10.8), Y(midChordC(10.8, 0.42))), angle: LABEL_ANGLE, name: "TANK 2" },
};

// ---------------------------------------------------------------------------
// Colours

/** Fuel feed: the FCOM schematic's magenta. */
export const FUEL = "#e879f9";
export const REFUEL = "#60a5fa";
export const VENT = "#2dd4bf";
const SCAVENGE = "#fb923c";
/** NEA (aire enriquecido en nitrógeno): violeta, para no confundirse con el lima de la transferencia del TP5. */
export const NEA = "#a78bfa";
export const IDLE = "var(--color-sim-line-inactive)";
/** Falla: el mismo rojo que el resto de las indicaciones de falla del simulador. */
export const FAILED = RED;

export const FEED_TEXT: Record<FeedKind, string> = {
  pressure: "CON PRESIÓN DE BOMBAS",
  suction: "ALIMENTACIÓN POR SUCCIÓN",
  none: "sin presión",
};

// ---------------------------------------------------------------------------
// Glyphs

/**
 * Fuel line: dark casing, coloured core (dashed for suction feed), white dashes
 * running along it while fuel flows.
 */
/**
 * Group where the fuel lines draw their dark casing. The casings of a layer go
 * under every coloured core, so bends and tees read as one continuous pipe
 * instead of one stretch laid over another.
 */
const FuelCasingTarget = createContext<SVGGElement | null>(null);

/** Puts the casings of the fuel lines inside it under all of their cores. */
export function FuelCasingLayer({ children }: { children: ReactNode }) {
  const [target, setTarget] = useState<SVGGElement | null>(null);
  return (
    <>
      <g ref={setTarget} className="pointer-events-none" />
      <FuelCasingTarget.Provider value={target}>{children}</FuelCasingTarget.Provider>
    </>
  );
}

export function FuelLine({
  points,
  color = FUEL,
  state,
  flowing = false,
  tier = "minor",
  dash,
  title,
}: {
  points: P[];
  color?: string;
  state: FeedKind | "active";
  flowing?: boolean;
  /** Jerarquía de la línea (ver LINE en plan-view-style). */
  tier?: LineTier;
  dash?: string;
  title?: string;
}) {
  const d = toPath(points);
  const { core: width, casing: casingWidth } = LINE[tier];
  const live = state !== "none";
  // Frente de presión: el combustible avanza al presurizarse la línea
  const { transitions, onDone, id } = useLineFront({ group: "fuel", runs: [points], active: live, color });
  const filling = transitions?.[0]?.kind === "fill";
  const shownLive = live && !filling;
  const casingTarget = useContext(FuelCasingTarget);
  const casing = (
    <path
      d={d}
      className="fill-none stroke-sim-bg [stroke-linecap:round] [stroke-linejoin:round]"
      strokeWidth={casingWidth}
    />
  );
  return (
    <g className="fill-none [stroke-linecap:round] [stroke-linejoin:round]">
      {title && <title>{title}</title>}
      {casingTarget ? createPortal(casing, casingTarget) : casing}
      <path
        d={d}
        stroke={shownLive ? color : IDLE}
        strokeWidth={shownLive ? width : width * 0.7}
        strokeDasharray={state === "suction" ? "0.9 0.6" : dash}
        opacity={shownLive ? 1 : 0.55}
      />
      {transitions?.map((transition, i) => (
        <FrontOverlay
          key={i}
          linkId={`${id}-${i}`}
          transition={transition}
          color={transition.color ?? color}
          width={width}
          onDone={onDone}
        />
      ))}
      {flowing && !transitions && <FlowDashes d={d} width={width} />}
    </g>
  );
}

/**
 * Where a fuel line hands over to another system (engine, APU): a card like
 * the consumer blocks of the pneumatic network, with an inner fuel coloured
 * contour while it takes fuel. `at` is the line end; the card sits beyond it.
 */
export function SystemTerminal({
  at,
  direction,
  label,
  title,
  active,
  offsetX = 0,
  size = "regular",
}: {
  at: P;
  direction: "up" | "down";
  label: string;
  title: string;
  active: boolean;
  /** Shifts the card sideways from the line end (to clear other layers). */
  offsetX?: number;
  size?: "regular" | "small";
}) {
  // Smaller than the pneumatic blocks: it sits inside the nacelle or by the APU compartment
  const width = size === "small" ? 8 : 9;
  const height = size === "small" ? 3.4 : 4;
  const cy = at[1] + (direction === "up" ? -height / 2 : height / 2);
  return (
    <g transform={`translate(${r2(at[0] + offsetX)} ${r2(cy)})`} className="select-none">
      <title>{`${title} · ${active ? "RECIBIENDO COMBUSTIBLE" : "sin consumo"}`}</title>
      <rect x={-width / 2} y={-height / 2} width={width} height={height} rx="1.1" fill="#090d16" stroke="#ffffff" strokeWidth="0.55" />
      {active && (
        <rect x={-width / 2 + 0.5} y={-height / 2 + 0.5} width={width - 1} height={height - 1} rx="0.7" fill="none" stroke={FUEL} strokeWidth="0.28" />
      )}
      <text y="0.55" textAnchor="middle" fontSize="1.55" fontWeight="bold" className="pointer-events-none fill-white font-sim-sans tracking-wide">
        {label}
      </text>
    </g>
  );
}

/** Centrifugal AC pump: circle with the triangle pointing to its discharge. */
export function PumpGlyph({ state, angle = 0 }: { state: "operating" | "off" | "low" | "failed"; angle?: number }) {
  const stroke = state === "failed" ? FAILED : state === "low" ? AMBER : "#ffffff";
  return (
    <g transform={`rotate(${angle})`}>
      <circle
        r="1.3"
        className="fill-sim-surface"
        stroke={stroke}
        strokeWidth="0.28"
        strokeDasharray={state === "failed" ? "0.5 0.35" : undefined}
      />
      <path
        d="M -0.55 -0.75 L 0.85 0 L -0.55 0.75 Z"
        fill={state === "operating" ? FUEL : state === "failed" ? FAILED : "#a1a1aa"}
      />
      {state === "failed" && <path d="M -0.8 -0.8 L 0.8 0.8 M -0.8 0.8 L 0.8 -0.8" stroke={FAILED} strokeWidth="0.2" />}
    </g>
  );
}

/** Check valve: box with the flow arrow (allowed direction along +x). */
export function CheckValveGlyph({ x, y, angle }: { x: number; y: number; angle: number }) {
  return (
    <g transform={`translate(${x} ${y}) rotate(${angle}) scale(0.32)`} className="pointer-events-none">
      <rect x="-2.8" y="-1.9" width="5.6" height="3.8" rx="0.5" className="fill-sim-surface stroke-white" strokeWidth="0.6" />
      <rect x="-2" y="-0.6" width="2" height="1.2" className="fill-white" />
      <polygon points="0,-1.4 2,0 0,1.4" className="fill-white" />
    </g>
  );
}

/**
 * Sonda capacitiva del FQIS vista en planta: los dos tubos coaxiales que
 * forman el capacitor. El compensador lleva el tubo interior lleno (siempre
 * sumergido).
 */
export function ProbeGlyph({ compensator = false }: { compensator?: boolean }) {
  return (
    <g className="pointer-events-none">
      <circle r="0.5" className="fill-sim-surface stroke-white" strokeWidth="0.13" />
      <circle r="0.2" className={compensator ? "fill-white" : "fill-none stroke-white"} strokeWidth="0.1" />
    </g>
  );
}

/** Escala de las clapetas (flappers / baffle check valves), la misma en los dos aviones. */
export const FLAPPER_SCALE = 1.5;

/**
 * Clapeta (flapper): caja con la hoja articulada arriba, abierta hacia +x, y
 * la flecha del único sentido de paso.
 */
export function FlapperGlyph() {
  return (
    <g className="pointer-events-none">
      <rect x="-0.8" y="-0.65" width="1.6" height="1.3" rx="0.15" className="fill-sim-surface stroke-white" strokeWidth="0.15" />
      {/* Asiento (costilla) y hoja abierta desde la bisagra */}
      <line x1="-0.3" y1="-0.45" x2="-0.3" y2="0.45" stroke="#71717a" strokeWidth="0.1" />
      <line x1="-0.3" y1="-0.42" x2="0.2" y2="0.38" stroke="#ffffff" strokeWidth="0.16" strokeLinecap="round" />
      <circle cx="-0.3" cy="-0.42" r="0.11" fill="#ffffff" />
      <path d="M 0.3 -0.35 L 0.62 -0.1 L 0.3 0.15 Z" fill={FUEL} />
    </g>
  );
}

/** Fueling valve: solenoid operated (override plunger), bow tie with an S. */
export function SolenoidValveGlyph({ open }: { open: boolean }) {
  // Contorno siempre blanco; abierta se rellena con el color de la carga
  return (
    <g transform="scale(0.32)">
      <path
        d="M -2.2 -1.7 L 0 0 L -2.2 1.7 Z M 2.2 -1.7 L 0 0 L 2.2 1.7 Z"
        className={open ? undefined : "fill-sim-surface"}
        fill={open ? REFUEL : undefined}
        stroke="#ffffff"
        strokeWidth="0.5"
        strokeLinejoin="round"
      />
      <line x1="0" y1="0" x2="0" y2="-2.3" stroke="#ffffff" strokeWidth="0.4" />
      <circle cy="-3.4" r="1.1" className="fill-sim-surface" stroke="#ffffff" strokeWidth="0.45" />
      <text y="-2.8" fontSize="1.6" fontWeight="bold" fill={open ? REFUEL : "#ffffff"} textAnchor="middle">
        S
      </text>
    </g>
  );
}

export function JetPumpGlyph({ active, color = FUEL }: { active: boolean; color?: string }) {
  return (
    <g transform={`scale(${0.36 * JET_PUMP_SCALE})`}>
      <path
        d="M -3 -1.8 L -0.6 -0.6 L 0.6 -0.6 L 3 -1.6 L 3 1.6 L 0.6 0.6 L -0.6 0.6 L -3 1.8 Z"
        className="fill-sim-surface"
        stroke="#ffffff"
        strokeWidth="0.55"
        strokeLinejoin="round"
      />
      {/* Tobera motriz: con color mientras hay caudal motriz */}
      <line x1="-2.2" y1="0" x2="0.4" y2="0" stroke={active ? color : "#a1a1aa"} strokeWidth="0.45" />
    </g>
  );
}

/** Fuel filter: square with a mesh; amber when contaminated. */
export function FilterGlyph({ clogged }: { clogged: boolean }) {
  const color = clogged ? AMBER : "#ffffff";
  return (
    <g>
      <rect x="-0.9" y="-0.9" width="1.8" height="1.8" rx="0.2" className="fill-sim-surface" stroke={color} strokeWidth="0.24" />
      <path d="M -0.9 0.9 L 0.9 -0.9 M -0.9 0 L 0 -0.9 M 0 0.9 L 0.9 0" stroke={color} strokeWidth="0.14" />
    </g>
  );
}

export function TankPort({ at, color }: { at: P; color: string }) {
  // Contorno blanco como el resto de los símbolos; el color de la línea va en el punto
  return (
    <g>
      <circle cx={at[0]} cy={at[1]} r="0.42" className="fill-sim-surface stroke-white" strokeWidth="0.16" />
      <circle cx={at[0]} cy={at[1]} r="0.18" fill={color} />
    </g>
  );
}

/** Toma NACA del venteo vista en planta: contorno blanco y el color del venteo adentro. */
export function VentScoopGlyph() {
  return (
    <g className="pointer-events-none">
      {/* Su tapa redonda en el intradós, de fondo como las tapas de inspección */}
      <circle r="1.7" fill="none" stroke="#a1a1aa" strokeOpacity="0.3" strokeWidth="0.12" />
      <path d="M -0.9 0 L 0 -0.9 L 0.9 0 L 0.45 0.8 L -0.45 0.8 Z" className="fill-sim-surface stroke-white" strokeWidth="0.18" strokeLinejoin="round" />
      <path d="M -0.45 0.05 L 0 -0.42 L 0.45 0.05 L 0.22 0.42 L -0.22 0.42 Z" fill={VENT} />
    </g>
  );
}

// ---------------------------------------------------------------------------
// Tanks

function TankShape({ tank }: { tank: TankId }) {
  const { state } = useFuel();
  const fraction = state.quantityKg[tank] / TANK_CAPACITY_KG[tank];
  return (
    <polygon
      points={TANK_SHAPES[tank].map((p) => p.join(",")).join(" ")}
      fill={FUEL}
      fillOpacity={0.05 + 0.2 * fraction}
      stroke={FUEL}
      strokeOpacity={0.45}
      strokeWidth="0.3"
      className="pointer-events-none"
    />
  );
}

/** Tank structure: tank end ribs, rib 8 baffle check valves, spars, surge tanks. */
function TankStructure() {
  return (
    <g className="pointer-events-none">
      {(["left", "right"] as const).map((side) => (
        <g key={side}>
          <polygon
            points={SURGE_SHAPE.map((p) => onSide(side, p).join(",")).join(" ")}
            className="fill-zinc-500/10 stroke-zinc-500"
            strokeWidth="0.25"
          />
          {[RIB5, RIB22, RIB25].map((k) => {
            const [x] = onSide(side, [X(-k), 0]);
            return <line key={k} x1={x} y1={frontSparY(k)} x2={x} y2={rearSparY(k)} className="stroke-zinc-400" strokeWidth="0.32" />;
          })}
          <line
            x1={onSide(side, [X(-RIB8), 0])[0]}
            y1={frontSparY(RIB8)}
            x2={onSide(side, [X(-RIB8), 0])[0]}
            y2={rearSparY(RIB8)}
            className="stroke-zinc-500"
            strokeWidth="0.22"
            strokeDasharray="0.7 0.45"
          />
          {[frontSparY, rearSparY].map((spar, i) => (
            <line
              key={i}
              x1={onSide(side, [X(-SIDE_OF_BODY), 0])[0]}
              y1={spar(SIDE_OF_BODY)}
              x2={onSide(side, [X(-RIB25), 0])[0]}
              y2={spar(RIB25)}
              className="stroke-zinc-500"
              strokeWidth="0.18"
            />
          ))}
          {/* Centred in the surge tank, along the wing sweep */}
          <g transform={`translate(${surgeLabelAt(side).join(" ")}) rotate(${side === "left" ? -LABEL_ANGLE : LABEL_ANGLE})`}>
            <TinyLabel x={0} y={0} className="fill-zinc-500">
              SURGE
            </TinyLabel>
          </g>
        </g>
      ))}
    </g>
  );
}

/** Rib 8 baffle check valves and the surge tank float / drain valves (static). */
function TankValves() {
  return (
    <g>
      {(["left", "right"] as const).map((side) => {
        const [x] = onSide(side, [X(-RIB8), 0]);
        const midY = (frontSparY(RIB8) + rearSparY(RIB8)) / 2 + 3;
        const [fx, fy] = ventFloatValve(side);
        const [dx, dy] = surgeDrainCheck(side);
        return (
          <g key={side}>
            <g transform={`translate(${x} ${midY})`}>
              <title>Rib 8: baffle check valves (el combustible pasa sólo hacia adentro, a las bombas)</title>
              <circle r="1.4" fill="transparent" />
              {/* Espejado en el ala derecha: el paso permitido siempre apunta al eje */}
              <g transform={`scale(${side === "left" ? FLAPPER_SCALE : -FLAPPER_SCALE} ${FLAPPER_SCALE})`}>
                <FlapperGlyph />
              </g>
            </g>
            <g transform={`translate(${fx} ${fy})`}>
              <title>{`Fuel vent float valve · rib 22 · tanque ${side === "left" ? "1" : "2"} ↔ surge tank: iguala la presión en crucero y descenso, cuando el extremo exterior es el punto alto (JCT-0151 28-13)`}</title>
              <circle r="0.7" className="fill-sim-surface stroke-white" strokeWidth="0.2" />
              <circle cy="0.15" r="0.28" fill={VENT} />
            </g>
            <g>
              <title>{`Surge tank drain check valve · rib 22 · surge tank → tanque ${side === "left" ? "1" : "2"}`}</title>
              <CheckValveGlyph x={dx} y={dy} angle={side === "left" ? 0 : 180} />
            </g>
          </g>
        );
      })}
    </g>
  );
}

/** Nombre y cantidad del tanque (la carga se ajusta desde el panel de estado del avión). */
function TankLabel({ tank }: { tank: TankId }) {
  const { state } = useFuel();
  const { at, angle, name } = TANK_LABEL[tank];
  const kg = state.quantityKg[tank];
  return (
    <g transform={`translate(${at[0]} ${at[1]}) rotate(${angle})`}>
      <title>{`${name}: ${Math.round(kg)} kg de ${TANK_CAPACITY_KG[tank]} kg utilizables (FCOM 12.20.4)`}</title>
      <text y="-0.35" textAnchor="middle" fontSize="1.15" fontWeight="bold" className="pointer-events-none fill-zinc-300 font-sim-sans tracking-wide">
        {name}
      </text>
      <text y="1.05" textAnchor="middle" fontSize="1.05" className="pointer-events-none fill-zinc-400 font-sim-sans tabular-nums">
        {`${Math.round(kg)} kg`}
      </text>
    </g>
  );
}

// ---------------------------------------------------------------------------
// Feed network

function useFeedState() {
  const { state, indications } = useFuel();
  const pressure = (side: FeedSide) =>
    indications.engines[side === "left" ? "eng1" : "eng2"].feed.kind === "pressure" ||
    (side === "left" && indications.apu.feed.kind === "pressure");
  // Pumps actually delivering fuel: to a running consumer or a ground transfer
  const delivering = new Set<PumpId>([
    ...(["eng1", "eng2"] as const).flatMap((engine) => (state.running[engine] ? indications.engines[engine].feed.pumps : [])),
    ...(state.running.apu ? indications.apu.feed.pumps : []),
    // Ground transfer through the manual defueling valve, or defueling to the truck
    ...(Object.values(indications.fueling.valveOpen).some(Boolean) ? indications.fueling.transferFeed.pumps : []),
    ...indications.fueling.defuelFeed.pumps,
  ]);
  const defuelSuction = (tank: "tank1" | "tank2") =>
    indications.fueling.defuelFeed.kind === "suction" && indications.fueling.defuelFeed.tanks.includes(tank);
  const sideKind = (side: FeedSide): FeedKind => {
    if (pressure(side)) return "pressure";
    const engine: EngineId = side === "left" ? "eng1" : "eng2";
    const suction =
      (state.running[engine] && indications.engines[engine].feed.kind === "suction") ||
      (side === "left" && state.running.apu && indications.apu.feed.kind === "suction") ||
      defuelSuction(side === "left" ? "tank1" : "tank2");
    if (suction) return "suction";
    return side === "right" && indications.fueling.defuelFeed.kind === "pressure" ? "pressure" : "none";
  };
  return { state, indications, delivering, sideKind, defuelSuction };
}

/**
 * The feed manifold as one line from the left spar valve to the right one
 * through the crossfeed valve, with the points where fuel enters (pump
 * discharges, suction bypass) or leaves (engines, APU, defueling line).
 */
type ManifoldNode = { id: string; side: FeedSide; at: P };
const MANIFOLD_NODES: ManifoldNode[] = (() => {
  const side = (s: FeedSide): ManifoldNode[] => {
    const n = s === "left" ? 1 : 2;
    const on = (p: P) => onSide(s, p);
    const nodes: (ManifoldNode | null)[] = [
      { id: `spar${n}`, side: s, at: on(LEFT.manifoldEnd) },
      { id: `aft${n}`, side: s, at: on(manifoldAt(STA.aft)) },
      { id: `bypass${n}`, side: s, at: on(manifoldAt(STA.bypass)) },
      s === "left" ? { id: "apu", side: s, at: LEFT.apuTee } : { id: "defuel", side: s, at: on(manifoldAt(STA.tap)) },
      { id: `fwd${n}`, side: s, at: on(manifoldAt(STA.fwd)) },
      { id: `wingStart${n}`, side: s, at: on(LEFT.wingStart) },
      { id: `centerKnee${n}`, side: s, at: on(LEFT.centerKnee) },
      { id: `dropTop${n}`, side: s, at: on(LEFT.dropTop) },
      { id: s === "left" ? "ctrL" : "ctrR", side: s, at: CROSSFEED_TEE[s] },
    ];
    return nodes.filter((node): node is ManifoldNode => node !== null);
  };
  // Outboard to inboard on the left, the crossfeed between the center pumps, inboard to outboard on the right
  return [...side("left"), { id: "crossfeed", side: "left", at: CROSSFEED_VALVE }, ...side("right").reverse()];
})();
const MANIFOLD_INDEX_RAW = new Map(MANIFOLD_NODES.map((node, i) => [node.id, i]));
const manifoldIndex = (id: string) => MANIFOLD_INDEX_RAW.get(id)!;

/**
 * Net fuel flow in each manifold segment (segment i joins nodes i and i + 1):
 * positive toward the right spar valve, negative toward the left one.
 */
function manifoldSegmentFlows(state: FuelSystemState, indications: FuelIndications): number[] {
  const flows = MANIFOLD_NODES.slice(1).map(() => 0);
  const route = (sources: string[], consumer: string) => {
    const to = manifoldIndex(consumer);
    for (const source of sources) {
      const from = manifoldIndex(source);
      const sign = to > from ? 1 : -1;
      for (let i = Math.min(from, to); i < Math.max(from, to); i++) flows[i] += sign / sources.length;
    }
  };
  for (const engine of ["eng1", "eng2"] as const) {
    if (!state.running[engine]) continue;
    const { feed } = indications.engines[engine];
    const n = engine === "eng1" ? 1 : 2;
    if (feed.kind === "pressure") route(feed.pumps, `spar${n}`);
    else if (feed.kind === "suction") route([`bypass${n}`], `spar${n}`);
  }
  // The APU suction feed has its own line from tank No. 1
  if (state.running.apu && indications.apu.feed.kind === "pressure") route(indications.apu.feed.pumps, "apu");
  const { transferFeed, valveOpen, defuelFeed } = indications.fueling;
  if (transferFeed.kind === "pressure" && Object.values(valveOpen).some(Boolean)) route(transferFeed.pumps, "defuel");
  // Defueling to the truck: pump pressure, or suction through the bypass valves
  if (defuelFeed.kind === "pressure") route(defuelFeed.pumps, "defuel");
  else if (defuelFeed.kind === "suction") {
    route(defuelFeed.tanks.map((tank) => (tank === "tank1" ? "bypass1" : "bypass2")), "defuel");
  }
  return flows;
}

function ManifoldLines() {
  const { state, indications, delivering, sideKind, defuelSuction } = useFeedState();
  const flows = manifoldSegmentFlows(state, indications);
  return (
    <g data-fuel-zone="manifolds">
      {flows.map((flow, i) => {
        const a = MANIFOLD_NODES[i];
        const b = MANIFOLD_NODES[i + 1];
        // A segment belongs to the side of its outboard end (the crossfeed joins the left line)
        const side = b.id === "crossfeed" ? a.side : b.side;
        const kind = sideKind(side);
        return (
          <FuelLine
            key={`${a.id}-${b.id}`}
            points={flow < 0 ? [b.at, a.at] : [a.at, b.at]}
            state={kind}
            flowing={Math.abs(flow) > 1e-9}
            tier="major"
            title={`Manifold de alimentación ${side === "left" ? "izquierdo (motor 1)" : "derecho (motor 2)"} · ${FEED_TEXT[kind]}`}
          />
        );
      })}
      {(["left", "right"] as const).map((side) => {
        const engine: EngineId = side === "left" ? "eng1" : "eng2";
        const feed = indications.engines[engine].feed;
        const s = (p: P) => onSide(side, p);
        const bypassFlow =
          (state.running[engine] && feed.kind === "suction") || defuelSuction(side === "left" ? "tank1" : "tank2");
        return (
          <g key={side}>
            {/* Pumps → check valve → manifold */}
            {(side === "left" ? (["fwd1", "aft1", "ctrL"] as const) : (["fwd2", "aft2", "ctrR"] as const)).map((pump) => {
              const at = PUMP_AT[pump];
              const operating = indications.pumps[pump].operating;
              return (
                <FuelLine
                  key={pump}
                  points={[at, PUMP_OUTLET[pump]]}
                  state={operating ? "pressure" : "none"}
                  flowing={delivering.has(pump)}
                  title={`Descarga de la bomba ${PUMPS[pump].label} (con check valve)`}
                />
              );
            })}
            {/* Engine bypass valve: suction feed from the main tank */}
            <FuelLine
              points={[s(LEFT.bypassPort), s(manifoldAt(STA.bypass))]}
              state={bypassFlow ? "suction" : "none"}
              flowing={bypassFlow}
              dash="0.9 0.6"
              tier="minor"
              title={`Línea de succión · engine bypass valve del tanque ${side === "left" ? "1" : "2"}`}
            />
            <TankPort at={s(LEFT.bypassPort)} color={bypassFlow ? FUEL : IDLE} />
            <g>
              <title>{`Engine bypass valve · tanque ${side === "left" ? "1" : "2"} (alimentación por succión cuando no hay presión de bombas)`}</title>
              <CheckValveGlyph x={s(LEFT.bypassCheck)[0]} y={LEFT.bypassCheck[1]} angle={-90} />
            </g>
            {/* La FWD lleva la check valve integrada en la carcasa (sin símbolo aparte) */}
            {(side === "left" ? (["aft1", "ctrL"] as const) : (["aft2", "ctrR"] as const)).map((pump) => {
              const at = PUMP_AT[pump];
              const outlet = PUMP_OUTLET[pump];
              const span = outlet[1] - at[1];
              // Centrales: entre la bomba y el crossfeed; AFT: a mitad de la descarga
              const y = PUMPS[pump].tank === "center" ? at[1] - 3.4 : (at[1] + outlet[1]) / 2;
              return <CheckValveGlyph key={pump} x={at[0]} y={y} angle={span < 0 ? -90 : 90} />;
            })}
          </g>
        );
      })}
    </g>
  );
}

function PumpControl({ pump }: { pump: PumpId }) {
  const { state, indications, dispatch } = useFuel();
  const [x, y] = PUMP_AT[pump];
  const failed = state.pumpFailed[pump];
  const { operating, lowPressureLit } = indications.pumps[pump];
  const isCenter = PUMPS[pump].tank === "center";
  const autoOff = isCenter && state.centerPumpAutoOff[pump as CenterPumpId];
  const glyph = failed ? "failed" : operating ? "operating" : lowPressureLit ? "low" : "off";
  const status = failed
    ? "FALLADA"
    : operating
      ? "FUNCIONANDO"
      : autoOff
        ? "APAGADA AUTOMÁTICAMENTE por baja presión (poner el switch en OFF para resetear)"
        : !state.pumpSwitches[pump]
          ? "switch en OFF"
          : "SIN COMBUSTIBLE EN LA ENTRADA (baja presión)";
  // Descarga hacia su manifold: las FWD hacia atrás (el manifold corre detrás de ellas), el resto hacia adelante
  const discharge = pump.startsWith("fwd") ? 90 : -90;
  return (
    <g
      transform={`translate(${x} ${y})`}
      data-sensor-id={`fuel-pump-${pump}`}
      {...controlProps(`Bomba de combustible ${PUMPS[pump].label}: ${status}`, () =>
        dispatch({ type: "setPumpFailed", pump, failed: !failed }),
      )}
    >
      <title>{`Bomba de combustible ${PUMPS[pump].label} · ${isCenter ? "tanque central, larguero trasero (pared del hueco del tren)" : `tanque ${PUMPS[pump].tank === "tank1" ? "1" : "2"}, montada en el larguero ${pump.startsWith("fwd") ? "delantero (se ve detrás de los Krueger flaps; check valve integrada en la salida)" : "trasero (se ve desde el hueco del tren)"}`}
CA, centrífuga${isCenter ? ", mayor presión que las de los tanques principales" : ""}
Estado: ${status}${lowPressureLit ? " · luz LOW PRESSURE encendida" : ""}
(Clic para ${failed ? "reparar" : "simular la falla de la bomba"})`}</title>
      <circle r="1.8" fill="transparent" />
      <circle r="1.65" fill="none" stroke="#ffffff" strokeWidth="0.22" strokeDasharray="0.6 0.45" className="opacity-0 transition-opacity group-hover:opacity-80" />
      <PumpGlyph state={glyph} angle={discharge} />
    </g>
  );
}

function MotorValve({
  valve,
  at,
  angle,
  name,
  note,
}: {
  valve: MotorValveId;
  at: P;
  angle: number;
  name: string;
  note: string;
}) {
  const { state, dispatch } = useFuel();
  const open = state.valveOpen[valve];
  const stuck = state.valveStuck[valve];
  return (
    <g
      data-sensor-id={`fuel-valve-${valve}`}
      {...controlProps(`${name}: ${open ? "abierta" : "cerrada"}${stuck ? ", trabada" : ""}`, () =>
        dispatch({ type: "setValveStuck", valve, stuck: !stuck }),
      )}
    >
      <circle cx={at[0]} cy={at[1]} r="1.6" fill="transparent" />
      {stuck && <circle cx={at[0]} cy={at[1]} r="1.45" fill="none" stroke={AMBER} strokeWidth="0.22" strokeDasharray="0.5 0.35" />}
      <ShutoffValve
        x={at[0]}
        y={at[1]}
        angle={angle}
        open={open}
        title={`${name} · ${note}
Estado: ${open ? "ABIERTA" : "CERRADA"}${stuck ? " · TRABADA (no sigue su comando: luz brillante)" : ""}
(Clic para ${stuck ? "destrabarla" : "simular que se traba en su posición actual"})`}
      />
    </g>
  );
}

/**
 * Caja de un equipo (intercambiadores, HMU, FQPU): borde blanco y adentro un
 * glifo que muestra cómo funciona, sin letras (el nombre va en el tooltip).
 * Los glifos se dibujan en un marco propio (`GLYPH_FRAME_W` de ancho) y se
 * escalan al ancho de la caja.
 */
function EquipmentBox({ at, width, height, title, children }: { at: P; width: number; height: number; title: string; children: ReactNode }) {
  return (
    <g transform={`translate(${at[0]} ${at[1]})`}>
      <title>{title}</title>
      <rect x={-width / 2} y={-height / 2} width={width} height={height} rx="0.3" className="fill-sim-surface" stroke="#ffffff" strokeWidth="0.2" />
      <g transform={`scale(${r2(width / GLYPH_FRAME_W)})`} className="pointer-events-none">
        {children}
      </g>
    </g>
  );
}

/** Ancho del marco en que se dibujan los glifos de equipo (caja de 3,2 × 2,2). */
const GLYPH_FRAME_W = 3.2;
const GLYPH_DIM = "#a1a1aa";

/** Serpentín de intercambio con una onda de generador en la esquina: IDG oil cooler. */
function IdgCoolerGlyph() {
  return (
    <g fill="none">
      <path d="M -1.2 0.45 H -0.8 L -0.6 -0.6 L -0.2 0.6 L 0.2 -0.6 L 0.6 0.6 L 0.8 -0.45 H 1.2" stroke="#ffffff" strokeWidth="0.13" strokeLinejoin="round" />
      <circle cx="1.05" cy="-0.55" r="0.33" className="fill-sim-surface" stroke={GLYPH_DIM} strokeWidth="0.1" />
      <path d="M 0.85 -0.55 Q 0.95 -0.8 1.05 -0.55 T 1.25 -0.55" stroke={GLYPH_DIM} strokeWidth="0.09" />
    </g>
  );
}

/** Carcasa y tubos con deflectores y una gota de aceite: fuel/oil heat exchanger. */
function FuelOilHxGlyph() {
  return (
    <g>
      <path d="M -1.3 -0.5 H 0.5 M -1.3 0 H 0.5 M -1.3 0.5 H 0.5" stroke="#ffffff" strokeWidth="0.11" />
      <path d="M -0.7 -0.85 V -0.25 M -0.1 0.25 V 0.85" stroke="#71717a" strokeWidth="0.1" />
      <path d="M 1.05 -0.55 Q 1.4 0.05 1.05 0.35 Q 0.7 0.05 1.05 -0.55 Z" fill={GLYPH_DIM} />
    </g>
  );
}

/** Tres ondas de calor que suben: servo fuel heater. */
function HeaterGlyph() {
  return (
    <path
      d="M -0.6 0.55 Q -0.85 0.25 -0.6 0 T -0.6 -0.55 M 0 0.55 Q -0.25 0.25 0 0 T 0 -0.55 M 0.6 0.55 Q 0.35 0.25 0.6 0 T 0.6 -0.55"
      fill="none"
      stroke="#fb923c"
      strokeWidth="0.13"
      strokeLinecap="round"
    />
  );
}

/** Rotor de turbina del caudalímetro: transmisor de fuel flow. */
function FlowMeterGlyph() {
  return (
    <g fill="none" stroke="#ffffff">
      <circle r="0.6" strokeWidth="0.12" />
      <path d="M 0 0 Q 0.3 -0.2 0.25 -0.5 M 0 0 Q -0.3 0.2 -0.25 0.5 M 0 0 Q 0.2 0.3 0.5 0.25 M 0 0 Q -0.2 -0.3 -0.5 -0.25" strokeWidth="0.11" strokeLinecap="round" />
    </g>
  );
}

/** Un chip con patas y un punto de dato: procesador (FQPU). */
function ProcessorGlyph() {
  return (
    <g>
      <rect x="-0.6" y="-0.45" width="1.2" height="0.9" rx="0.1" fill="none" stroke="#ffffff" strokeWidth="0.11" />
      <path d="M -0.3 -0.45 V -0.75 M 0 -0.45 V -0.75 M 0.3 -0.45 V -0.75 M -0.3 0.45 V 0.75 M 0 0.45 V 0.75 M 0.3 0.45 V 0.75 M -0.6 0 H -1 M 0.6 0 H 1" stroke={GLYPH_DIM} strokeWidth="0.09" />
      <circle r="0.12" fill="#3b6bff" />
    </g>
  );
}

/**
 * Circuito de combustible dentro del motor, compartido por los dos aviones
 * (ver ENG): bomba de dos etapas, lazo de enfriamiento de aceite (IDG oil
 * cooler y fuel/oil heat exchanger), filtro, HMU con la engine fuel shutoff
 * valve y el servo fuel heater, transmisor de fuel flow e inyectores.
 */
export function EngineFuelCircuit({
  engine,
  supply,
  running,
  engineValveOpen,
  engineValveTitle,
  clogged,
  onToggleFilter,
  filterSensorId,
  filterNote = "",
}: {
  engine: EngineId;
  /** Estado de la línea que llega a la bomba. */
  supply: FeedKind;
  running: boolean;
  engineValveOpen: boolean;
  engineValveTitle: string;
  clogged: boolean;
  onToggleFilter: () => void;
  filterSensorId: string;
  filterNote?: string;
}) {
  const n = engine === "eng1" ? 1 : 2;
  const s = (p: P) => onSide(engine === "eng1" ? "left" : "right", p);
  const { pump, pumpHalf, loopX, idgY, fohxY, loopTopY, filterY, hpX, bypassX, hmuY, hmuHalf, heater, servoTapY, ffY, nozzlesY } = ENG;
  const [px, py] = pump;
  const pumpLeft = px - pumpHalf.w;
  const pumpRight = px + pumpHalf.w;
  const hmuTop = hmuY - hmuHalf.h;
  const hmuBottom = hmuY + hmuHalf.h;
  const [hx, hy] = heater;
  // Aguas abajo de la bomba hay presión con el motor girando
  const pumped: FeedKind = running ? "pressure" : supply;
  const toNozzles: FeedKind = engineValveOpen ? "pressure" : "none";
  const line = (points: P[], state: FeedKind, tier: LineTier, title: string) => (
    <FuelLine points={points.map(s)} state={state} flowing={running && state !== "none"} tier={tier} title={title} />
  );
  const [fx, fy] = s([px, filterY]);
  const [vx, vy] = s(ENGINE_VALVE);
  return (
    <g data-fuel-zone={`${engine}-core`}>
      {line(
        [[pumpLeft, py + 0.8], [loopX, py + 0.8], [loopX, loopTopY], [px, loopTopY], [px, py - pumpHalf.h]],
        pumped,
        "minor",
        `Motor ${n}: etapa LP de la bomba → IDG oil cooler → fuel/oil heat exchanger → filtro → etapa HP (el combustible enfría los dos aceites y se calienta)`,
      )}
      {line([[pumpRight, py + 0.8], [hpX, py + 0.8], [hpX, hmuBottom]], pumped, "minor", `Motor ${n}: etapa HP de la bomba → HMU`)}
      {line(
        [[hpX, servoTapY], [hx, servoTapY], [hx, hy + 0.6]],
        pumped,
        "fine",
        `Motor ${n}: combustible servo de la HMU al servo fuel heater (evita hielo en los servos)`,
      )}
      {line([[hx - 1, hy], [hpX + hmuHalf.w, hy]], pumped, "fine", `Motor ${n}: servo fuel heater → sección servo de la HMU`)}
      {line(
        [[bypassX, hmuBottom], [bypassX, py - 0.7], [pumpRight, py - 0.7]],
        pumped,
        "fine",
        `Motor ${n}: bypass de la HMU, el combustible sobrante vuelve a la bomba`,
      )}
      {line([[hpX, hmuTop], [hpX, nozzlesY]], toNozzles, "minor", `Motor ${n}: HMU → transmisor de fuel flow → inyectores`)}
      <SystemTerminal
        at={s([hpX, nozzlesY])}
        offsetX={engine === "eng1" ? px - hpX : hpX - px}
        direction="up"
        label={`ENG ${n}`}
        title={`Motor ${n} (CFM56-7B26): múltiple e inyectores de la cámara de combustión`}
        active={running}
      />
      {/* Bomba del motor: dos etapas en un mismo cuerpo, LP abajo y HP arriba */}
      <g transform={`translate(${s(pump).join(" ")})`}>
        <title>{`Bomba de combustible del motor ${n} (caja de accesorios): etapa LP de baja presión y etapa HP de engranajes · ${running ? "girando" : "detenida"}`}</title>
        <rect x={-pumpHalf.w} y={-pumpHalf.h} width={pumpHalf.w * 2} height={pumpHalf.h * 2} rx="0.35" className="fill-sim-surface" stroke="#ffffff" strokeWidth="0.22" />
        <line x1={-pumpHalf.w} x2={pumpHalf.w} y1="0" y2="0" stroke="#71717a" strokeWidth="0.12" />
        {/* Etapa HP: dos engranajes; etapa LP: impulsor centrífugo */}
        <g fill="none" stroke={running ? FUEL : "#a1a1aa"} className="pointer-events-none">
          <circle cx="-0.42" cy="-0.75" r="0.42" strokeWidth="0.12" />
          <circle cx="0.42" cy="-0.75" r="0.42" strokeWidth="0.12" strokeDasharray="0.16 0.1" />
          <circle cy="0.75" r="0.55" strokeWidth="0.12" />
          <path d="M 0 0.75 Q 0.28 0.44 0.47 0.48 M 0 0.75 Q -0.28 1.06 -0.47 1.02 M 0 0.75 Q 0.31 1.02 0.27 1.22 M 0 0.75 Q -0.31 0.48 -0.27 0.28" strokeWidth="0.1" strokeLinecap="round" />
        </g>
      </g>
      <EquipmentBox
        at={s([loopX, idgY])}
        width={2.2}
        height={1.6}
        title={`IDG oil cooler · motor ${n}: el combustible de la etapa LP enfría el aceite del generador (IDG)`}
      >
        <IdgCoolerGlyph />
      </EquipmentBox>
      <EquipmentBox
        at={s([loopX, fohxY])}
        width={2.2}
        height={1.6}
        title={`Fuel/oil heat exchanger · motor ${n}: enfría el aceite del motor y calienta el combustible antes del filtro`}
      >
        <FuelOilHxGlyph />
      </EquipmentBox>
      <EquipmentBox
        at={s(heater)}
        width={2}
        height={1.2}
        title={`Servo fuel heater · motor ${n}: calienta con aceite el combustible de los servos de la HMU`}
      >
        <HeaterGlyph />
      </EquipmentBox>
      <g transform={`translate(${s([hpX, hmuY]).join(" ")})`}>
        <title>{`HMU (hydromechanical unit) · motor ${n}: dosifica el combustible a los inyectores según la EEC; contiene la engine fuel shutoff valve`}</title>
        <rect x={-hmuHalf.w} y={-hmuHalf.h} width={hmuHalf.w * 2} height={hmuHalf.h * 2} rx="0.3" className="fill-sim-surface" stroke="#ffffff" strokeWidth="0.2" />
        {/* Aguja dosificadora entrando en su asiento (la shutoff valve va más abajo) */}
        <g transform={`translate(0 ${r2(-hmuHalf.h + 0.95)})`} className="pointer-events-none">
          <path d="M -0.9 -0.35 H -0.25 M 0.25 -0.35 H 0.9" stroke="#ffffff" strokeWidth="0.14" />
          <path d="M 0 0.15 L -0.22 -0.5 H 0.22 Z" fill="#ffffff" />
          <path d="M 0 0.15 V 0.55" stroke="#ffffff" strokeWidth="0.12" />
          <path d="M -0.4 0.6 H 0.4" stroke={GLYPH_DIM} strokeWidth="0.1" />
        </g>
      </g>
      <ShutoffValve x={vx} y={vy} open={engineValveOpen} title={engineValveTitle} />
      <EquipmentBox
        at={s([hpX, ffY])}
        width={2}
        height={1.2}
        title={`Transmisor de fuel flow · motor ${n}: mide el caudal a los inyectores (indicación FF y FUEL USED, que se integra de este caudal; error ~12 % en ralentí, < 0,5 % en crucero)`}
      >
        <FlowMeterGlyph />
      </EquipmentBox>
      <g
        transform={`translate(${fx} ${fy})`}
        data-sensor-id={filterSensorId}
        {...controlProps(`Filtro de combustible del motor ${n}: ${clogged ? "contaminado" : "normal"}`, onToggleFilter)}
      >
        <title>{`Filtro de combustible · motor ${n}: después de los intercambiadores, antes de la etapa HP${filterNote}
El presostato diferencial enciende FILTER BYPASS con el bypass inminente (hielo o contaminación)
Estado: ${clogged ? "CONTAMINADO · bypass inminente (luz FILTER BYPASS)" : "normal"}
(Clic para ${clogged ? "limpiarlo" : "simular un filtro contaminado"})`}</title>
        <rect x="-1.4" y="-1.4" width="2.8" height="2.8" fill="transparent" />
        <FilterGlyph clogged={clogged} />
      </g>
    </g>
  );
}

function EngineSupply({ engine }: { engine: EngineId }) {
  const { state, indications, dispatch } = useFuel();
  const side = ENGINE_SIDE[engine];
  const n = engine === "eng1" ? 1 : 2;
  const s = (p: P) => onSide(side, p);
  const sparOpen = state.valveOpen[engine === "eng1" ? "spar1" : "spar2"];
  const lights = indications.engines[engine];
  // Suction only exists while the engine draws fuel; pump pressure is there anyway
  const lineKind: FeedKind = lights.feed.kind === "suction" && !state.running[engine] ? "none" : lights.feed.kind;
  const supply: FeedKind = sparOpen ? lineKind : "none";
  const clogged = state.filterClogged[engine];
  return (
    <g data-fuel-zone={engine}>
      <FuelLine
        points={[s(LEFT.manifoldEnd), s([LEFT.sparValve[0], LEFT.manifoldEnd[1]]), s(LEFT.sparValve)]}
        state={lineKind}
        flowing={state.running[engine]}
        tier="major"
        title={`Manifold de alimentación ${n} → spar valve (larguero delantero, afuera del pilón)`}
      />
      {/* Spar valve → leading edge → strut → engine fuel pump */}
      <FuelLine
        points={[...engineFuelLine(engine).slice(0, 2), s(ENGINE_PUMP_INLET)]}
        state={supply}
        flowing={state.running[engine]}
        tier="major"
        title={`Línea de combustible al motor ${n} (spar valve → borde de ataque → pilón → bomba del motor)`}
      />
      <EngineFuelCircuit
        engine={engine}
        supply={supply}
        running={state.running[engine]}
        engineValveOpen={lights.engineValveOpen}
        engineValveTitle={`Engine fuel shutoff valve · motor ${n} (en la HMU; actuada por combustible, controlada por solenoide; battery bus)
Estado: ${lights.engineValveOpen ? "ABIERTA" : "CERRADA"}${lights.engineValveLight === "bright" ? " · comandada abierta pero el motor no gira (luz brillante)" : ""}`}
        clogged={clogged}
        onToggleFilter={() => dispatch({ type: "setFilterClogged", engine, clogged: !clogged })}
        filterSensorId={`fuel-filter-${engine}`}
      />
      <MotorValve
        valve={engine === "eng1" ? "spar1" : "spar2"}
        at={sparValveAt(engine)}
        angle={-90}
        name={`Spar fuel shutoff valve · motor ${n}`}
        note="larguero delantero, afuera del pilón; motor DC (hot battery bus y batería propia detrás del panel B6, cierra aun sin electricidad); se abre con start lever en IDLE y fire switch adentro"
      />
      <TinyLabel x={s([LEFT.sparValve[0] - 1.8, 0])[0]} y={LEFT.sparValve[1] + 0.4} anchor={side === "left" ? "end" : "start"}>
        SPAR
      </TinyLabel>
    </g>
  );
}

function CrossfeedValve() {
  return (
    <MotorValve
      valve="crossfeed"
      at={CROSSFEED_VALVE}
      angle={0}
      name="Crossfeed valve"
      note="larguero trasero, lado derecho del tanque central junto al costado del fuselaje, acceso por el pozo del tren derecho (JCT-0151); motor de 28 V CC (battery bus); une los manifolds de los motores 1 y 2"
    />
  );
}

function ApuSupply() {
  const { state, indications } = useFuel();
  const feed = indications.apu.feed;
  const sovOpen = state.valveOpen.apu;
  const running = state.running.apu;
  const bypass = running && feed.kind === "suction";
  return (
    <g data-fuel-zone="apu">
      <FuelLine
        points={APU_TANK_LINE}
        state={feed.kind === "pressure" ? "pressure" : bypass ? "suction" : "none"}
        flowing={running}
        tier="minor"
        title="Línea del APU: arranca en el tanque 1, atraviesa el tanque central por el larguero trasero hasta la shutoff valve (JCT-0151)"
      />
      <FuelLine
        points={[APU_BYPASS_IN, [LEFT.apuTee[0], APU_BYPASS_IN[1]]]}
        state={bypass ? "suction" : "none"}
        flowing={bypass}
        tier="minor"
        title="Línea de succión del APU desde el tanque 1 (APU bypass valve)"
      />
      <TankPort at={APU_BYPASS_IN} color={bypass ? FUEL : IDLE} />
      <FuelLine
        points={APU_FUEL_LINE}
        state={sovOpen && feed.kind !== "none" ? feed.kind : "none"}
        flowing={running}
        tier="minor"
        title="Línea de combustible al APU (con camisa, por el costado izquierdo del fuselaje; recorrido ilustrativo)"
      />
      <SystemTerminal
        at={APU_FUEL_LINE[APU_FUEL_LINE.length - 1]}
        direction="down"
        label="APU"
        title="APU (cono de cola): toma combustible del manifold izquierdo o, sin bombas, por succión del tanque 1"
        active={running}
        offsetX={0.9}
        size="small"
      />
      <CheckValveGlyph x={APU_CHECK[0]} y={APU_CHECK[1]} angle={90} />
      <g>
        <title>APU bypass valve · succión desde el tanque 1 cuando no hay presión de bombas</title>
        {/* Flow from the tank inlet outboard into the APU line */}
        <CheckValveGlyph x={(APU_BYPASS_IN[0] + LEFT.apuTee[0]) / 2} y={APU_BYPASS_IN[1]} angle={180} />
      </g>
      <MotorValve
        valve="apu"
        at={APU_FUEL_SHUTOFF_VALVE_AT}
        angle={-90}
        name="APU fuel shutoff valve"
        note="larguero trasero de la sección central, acceso por el pozo del tren izquierdo; motor de 28 V CC; abre con el APU andando, la cierran el fire switch del APU y la manija del P28"
      />
      <TinyLabel x={APU_FUEL_SHUTOFF_VALVE_AT[0] - 1.8} y={APU_FUEL_SHUTOFF_VALVE_AT[1]} anchor="end">
        APU
      </TinyLabel>
    </g>
  );
}

function Scavenge() {
  const { indications, state } = useFuel();
  const active = indications.scavengeActive;
  return (
    <g data-fuel-zone="scavenge">
      <title>{`Center tank fuel scavenge jet pump · larguero delantero izquierdo
La mueve el caudal de la bomba FWD del tanque 1 (tobera): aspira el remanente del central y lo descarga en el tanque 1
Empieza con el tanque 1 a la mitad (≈ 1990 kg) y sigue el resto del vuelo
Estado: ${active ? "TRANSFIRIENDO" : state.scavengeLatched ? "armado (falta la bomba FWD 1 o combustible en el central)" : "inactivo"}`}</title>
      <FuelLine points={SCAVENGE_MOTIVE} color={SCAVENGE} state={active ? "active" : "none"} flowing={active} tier="fine" dash="0.8 0.5" />
      <FuelLine points={SCAVENGE_SUCTION} color={SCAVENGE} state={active ? "active" : "none"} flowing={active} tier="minor" dash="0.8 0.5" />
      <TankPort at={SCAVENGE_INLET} color={active ? SCAVENGE : IDLE} />
      <FuelLine
        points={[[JET_PUMP[0] - JET_HALF_LENGTH, JET_PUMP[1]], SCAVENGE_OUTLET]}
        color={SCAVENGE}
        state={active ? "active" : "none"}
        flowing={active}
        tier="minor"
      />
      <TankPort at={SCAVENGE_OUTLET} color={active ? SCAVENGE : IDLE} />
      {/* Nozzle on the inboard end, diffuser opening outboard */}
      <g transform={`translate(${JET_PUMP[0]} ${JET_PUMP[1]}) rotate(180)`}>
        <JetPumpGlyph active={active} color={SCAVENGE} />
      </g>
    </g>
  );
}

/** Net fuel flow in each gallery segment (positive toward the right wing). */
function gallerySegmentFlows(indications: FuelIndications, truck: boolean): number[] {
  const flows = GALLERY_NODES.slice(1).map(() => 0);
  const index = new Map(GALLERY_NODES.map((node, i) => [node.id, i]));
  const route = (from: string, to: string) => {
    const a = index.get(from as TankId)!;
    const b = index.get(to as TankId)!;
    for (let i = Math.min(a, b); i < Math.max(a, b); i++) flows[i] += b > a ? 1 : -1;
  };
  const { valveOpen, transferFeed, defuelFeed } = indications.fueling;
  const source = truck ? "receptacle" : transferFeed.kind === "pressure" ? "defuel" : null;
  if (source) {
    for (const tank of Object.keys(valveOpen) as TankId[]) if (valveOpen[tank]) route(source, tank);
  }
  if (defuelFeed.kind !== "none") route("defuel", "receptacle");
  return flows;
}

// ---------------------------------------------------------------------------
// Fuel truck (refueler) parked ahead of the right wing leading edge, hose on
// the receptacle. Visual only. Rigid ~5000 gal airport refueler in plan view
// (conventional cab, elliptical tank with walkway and manholes, hose reel
// cabinet and lift deck at the rear), about 10.4 × 2.5 m, drawn to scale in
// the aircraft's own style: surface fill, muted outline, faint panel lines.

/**
 * Truck pose: rear end center (s, c in m) and heading (deg, clockwise from
 * the aircraft's nose direction). Parked at an angle ahead of the leading
 * edge, nose out and forward so it can drive away without backing up; the
 * rear corners stay ~2 m ahead of the leading edge.
 */
const TRUCK_REAR: P = [10.2, 17.6];
const TRUCK_HEADING = 30;
/** Truck frame: x across (+ = right side), y aft from the front bumper (m). */
const TRUCK_LENGTH = 10.43;
/** Hose exit: roller guide on the left side of the reel cabinet, truck frame (m). */
const TRUCK_HOSE_EXIT: P = [-1.4, 9.4];

/** Truck frame (m) → plan (s, c in m). */
function truckToPlan([x, y]: P): P {
  const a = (TRUCK_HEADING * Math.PI) / 180;
  const dy = y - TRUCK_LENGTH;
  return [TRUCK_REAR[0] + x * Math.cos(a) - dy * Math.sin(a), TRUCK_REAR[1] + x * Math.sin(a) + dy * Math.cos(a)];
}

/**
 * Hose: cubic Bézier (s, c in m) from the reel guide to the receptacle,
 * sampled for FuelLine. It leaves the guide square to the truck's side, lies
 * slack on the ramp and sweeps aft, coming up into the receptacle from
 * outboard, as the 2.5 in hose does once pulled off the reel.
 */
const TRUCK_HOSE: P[] = (() => {
  const p0 = truckToPlan(TRUCK_HOSE_EXIT);
  const p1 = truckToPlan([TRUCK_HOSE_EXIT[0] - 1.1, TRUCK_HOSE_EXIT[1]]);
  const p3: P = [RECEPTACLE_S, (RECEPTACLE[1] - Y(0)) / U];
  const p2: P = [p3[0] + 1.1, p3[1] - 1.3];
  return Array.from({ length: 25 }, (_, i) => {
    const t = i / 24;
    const u = 1 - t;
    const w = [u * u * u, 3 * u * u * t, 3 * u * t * t, t * t * t];
    const s = w[0] * p0[0] + w[1] * p1[0] + w[2] * p2[0] + w[3] * p3[0];
    const c = w[0] * p0[1] + w[1] * p1[1] + w[2] * p2[1] + w[3] * p3[1];
    return pt(X(s), Y(c));
  });
})();
/**
 * Right wing leading edge in the plan view (px), from root to tip, the same
 * segment as the aircraft outline (#boeing-737-800-outline).
 */
const RIGHT_LE: [P, P] = [
  [456.1, 258.3],
  [604.9, 338.2],
];
/** Hose split at the leading edge: in the open, and hidden under the wing. */
const [TRUCK_HOSE_OPEN, TRUCK_HOSE_HIDDEN] = (() => {
  const [[x0, y0], [x1, y1]] = RIGHT_LE;
  // > 0 aft of the leading edge (under the wing)
  const side = ([x, y]: P) => (x1 - x0) * (y - y0) - (y1 - y0) * (x - x0);
  const i = TRUCK_HOSE.findIndex((q) => side(q) > 0);
  if (i <= 0) return [TRUCK_HOSE, [] as P[]];
  const a = TRUCK_HOSE[i - 1];
  const b = TRUCK_HOSE[i];
  const t = side(a) / (side(a) - side(b));
  const cut = pt(a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1]));
  return [[...TRUCK_HOSE.slice(0, i), cut], [cut, ...TRUCK_HOSE.slice(i)]];
})();
/** Underwing nozzle on the receptacle, aligned with the hose's last stretch (deg). */
const TRUCK_NOZZLE_ANGLE = (() => {
  const [a, b] = TRUCK_HOSE.slice(-3);
  return r2((Math.atan2(b[1] - a[1], b[0] - a[0]) * 180) / Math.PI);
})();

/** Leading edge piece redrawn over the hose crossing (±1 m along the edge). */
const LE_OVER_HOSE: P[] = (() => {
  const [[x0, y0], [x1, y1]] = RIGHT_LE;
  const len = Math.hypot(x1 - x0, y1 - y0);
  const [ux, uy] = [((x1 - x0) / len) * U, ((y1 - y0) / len) * U];
  const [cx, cy] = TRUCK_HOSE_HIDDEN[0] ?? RECEPTACLE;
  return [pt(cx - ux, cy - uy), pt(cx + ux, cy + uy)];
})();

/** Px of the plan view expressed in truck metres, so strokes match the aircraft drawing. */
const px = (n: number) => n / U;

export function FuelTruck({ flow }: { flow: "in" | "out" | "none" }) {
  const detail = { fill: "none", stroke: "#424b46", strokeWidth: px(0.6), strokeOpacity: 0.9 } as const;
  const body = { className: "fill-sim-surface stroke-sim-text-muted", strokeWidth: px(0.8), strokeLinejoin: "round" } as const;
  return (
    <g data-fuel-zone="fuel-truck">
      {/* Manguera: el tramo bajo el ala va atenuado, como visto a través del ala (sin
          punteado: en estas capas el trazo punteado es alimentación por succión) */}
      {(flow === "out" ? [TRUCK_HOSE_HIDDEN, TRUCK_HOSE_OPEN] : [TRUCK_HOSE_OPEN, TRUCK_HOSE_HIDDEN]).map((run, i) => {
        const hidden = run === TRUCK_HOSE_HIDDEN;
        if (run.length < 2) return null;
        return (
          <g key={i} opacity={hidden ? 0.4 : 1}>
            <FuelLine
              points={flow === "out" ? [...run].reverse() : run}
              color={REFUEL}
              state="active"
              flowing={flow !== "none"}
              tier="major"
              title={`Manguera del camión al receptáculo${hidden ? " (pasa por debajo del ala)" : ""}${
                flow === "in" ? " · CARGANDO" : flow === "out" ? " · DESCARGANDO AL CAMIÓN" : ""
              }`}
            />
          </g>
        );
      })}
      {/* El borde de ataque pasa por encima de la manguera donde la cruza */}
      {TRUCK_HOSE_HIDDEN.length > 0 && (
        <path
          d={toPath(LE_OVER_HOSE)}
          className="pointer-events-none fill-none stroke-sim-text-muted"
          strokeWidth="1"
          strokeLinecap="round"
        />
      )}
      {/* Pico de carga bajo ala (underwing nozzle) acoplado al receptáculo, con sus manijas */}
      <g
        transform={`translate(${RECEPTACLE[0]} ${RECEPTACLE[1]}) rotate(${TRUCK_NOZZLE_ANGLE}) scale(${U})`}
        className="pointer-events-none"
        opacity={0.4}
      >
        <rect x={-0.42} y={-0.11} width={0.36} height={0.22} rx={0.05} className="fill-sim-surface stroke-sim-text-muted" strokeWidth={px(0.8)} />
        <path d="M -0.3 -0.11 V -0.24 M -0.3 0.11 V 0.24" className="stroke-sim-text-muted" strokeWidth={px(0.8)} strokeLinecap="round" />
      </g>
      <g
        transform={`translate(${X(TRUCK_REAR[0])} ${Y(TRUCK_REAR[1])}) rotate(${TRUCK_HEADING}) scale(${U}) translate(0 ${-TRUCK_LENGTH})`}
        strokeLinecap="round"
      >
        <title>{`Camión de combustible (refueler) conectado a la estación de carga del ala derecha${
          flow === "in" ? " · cargando" : flow === "out" ? " · recibiendo el defueling" : " · sin caudal"
        }`}</title>
        {/* Espejos retrovisores */}
        <rect x={-1.45} y={2.15} width={0.22} height={0.32} rx={0.05} {...body} />
        <rect x={1.23} y={2.15} width={0.22} height={0.32} rx={0.05} {...body} />
        {/* Paragolpes y capot */}
        <rect x={-1.2} y={0} width={2.4} height={0.28} rx={0.1} {...body} />
        <path d="M -1 0.28 L -1.08 2.05 L 1.08 2.05 L 1 0.28 Z" {...body} />
        <path d="M 0 0.45 V 1.9 M -0.7 0.5 V 1.9 M 0.7 0.5 V 1.9" {...detail} />
        {/* Cabina: techo, parabrisas y baliza */}
        <rect x={-1.22} y={2.0} width={2.44} height={1.9} rx={0.22} {...body} />
        <path d="M -1.1 2.45 Q 0 2.3 1.1 2.45 M -1.22 3.6 H 1.22" {...detail} />
        <circle cx={0} cy={3.0} r={0.16} {...detail} />
        {/* Chasis visible entre cabina y tanque */}
        <path d="M -0.55 3.9 V 4.25 M 0.55 3.9 V 4.25" stroke="#71717a" strokeWidth={px(1)} />
        {/* Tanque: pasarela con baranda y tapas de inspección */}
        <rect x={-1.2} y={4.2} width={2.4} height={4.45} rx={0.55} {...body} />
        <path d="M -1.2 4.75 H 1.2 M -1.2 8.1 H 1.2" {...detail} />
        <rect x={-0.4} y={4.55} width={0.8} height={3.75} rx={0.08} {...detail} />
        {[5.2, 6.43, 7.66].map((y) => (
          <circle key={y} cx={0} cy={y} r={0.27} {...detail} />
        ))}
        {/* Gabinete de la bomba y el carrete de manguera, con la plataforma elevadora atrás */}
        <rect x={-1.25} y={8.7} width={2.5} height={1.35} rx={0.12} {...body} />
        <rect x={-0.95} y={9.05} width={1.9} height={0.7} rx={0.1} {...detail} />
        <path d="M -0.95 9.4 H 0.95 M -0.6 9.05 V 9.75 M 0 9.05 V 9.75 M 0.6 9.05 V 9.75" {...detail} />
        {/* Guía de rodillos por donde sale la manguera */}
        <rect x={-1.4} y={9.22} width={0.17} height={0.36} rx={0.04} {...body} />
        <rect x={-1.1} y={10.05} width={2.2} height={0.38} rx={0.06} {...body} />
        <path d="M -0.9 10.24 H 0.9" {...detail} strokeDasharray="0.12 0.12" />
      </g>
    </g>
  );
}

function FuelingStation({ onOpenPanel }: { onOpenPanel: () => void }) {
  const { state, indications, dispatch } = useFuel();
  const { fueling } = indications;
  const truck = state.fuelTruckConnected;
  const flows = gallerySegmentFlows(indications, truck);
  const galleryLive = truck || flows.some((flow) => flow !== 0);
  const defuelOpen = state.manualDefuelValveOpen;
  const defueling = fueling.defuelFeed.kind !== "none";
  // The defueling line holds fuel with its valve open and pressure on one end: truck or right manifold
  const defuelLineLive = defuelOpen && (truck || indications.engines.eng2.feed.kind === "pressure");
  const transfer = !truck && fueling.transferFeed.kind === "pressure" && Object.values(fueling.valveOpen).some(Boolean);
  const tankName = (tank: TankId) => (tank === "center" ? "tanque central" : `tanque ${tank === "tank1" ? "1" : "2"}`);
  return (
    <g data-fuel-zone="fueling">
      {/* Refuel gallery behind the front spar */}
      {flows.map((flow, i) => {
        const a = GALLERY_NODES[i].s;
        const b = GALLERY_NODES[i + 1].s;
        return (
          <FuelLine
            key={i}
            points={gallerySegment(flow < 0 ? b : a, flow < 0 ? a : b)}
            color={REFUEL}
            state={galleryLive ? "active" : "none"}
            flowing={flow !== 0}
            tier="minor"
            title="Galería de carga: del receptáculo a la fueling valve de cada tanque, por dentro de los tanques detrás del larguero delantero (recorrido ilustrativo)"
          />
        );
      })}
      <FuelLine
        points={fueling.defuelFeed.kind !== "none" ? [galleryAt(RECEPTACLE_S), RECEPTACLE] : [RECEPTACLE, galleryAt(RECEPTACLE_S)]}
        color={REFUEL}
        state={truck ? "active" : "none"}
        flowing={truck && (flows.some((flow) => flow !== 0))}
        tier="minor"
      />
      {(["tank1", "center", "tank2"] as const).map((tank) => {
        const open = fueling.valveOpen[tank];
        const { at, angle, outlet } = FUELING_VALVE[tank];
        return (
          <g key={tank}>
            <FuelLine
              points={outlet}
              color={REFUEL}
              state={open ? "active" : "none"}
              flowing={open}
              tier="minor"
              title={`Salida de la galería al ${tankName(tank)}${tank === "tank2" ? " (con difusor)" : ""}`}
            />
            <TankPort at={outlet[outlet.length - 1]} color={open ? REFUEL : IDLE} />
            <g transform={`translate(${at[0]} ${at[1]}) rotate(${angle})`}>
              <title>{`Fueling valve · ${tankName(tank)} (solenoide, con override manual)
Estado: ${open ? "ABIERTA · cargando" : "CERRADA"}${state.fuelingValveSwitches[tank] ? " · switch OPEN" : ""}
Se cierra sola con el tanque lleno (float switch)`}</title>
              <SolenoidValveGlyph open={open} />
            </g>
          </g>
        );
      })}
      <g>
        <title>Difusor de la línea de carga del tanque 2 (iguala el llenado con el tanque 1)</title>
        <rect x={DIFFUSER[0] - 0.55} y={DIFFUSER[1] - 0.7} width="1.1" height="1.4" className="fill-sim-surface stroke-white" strokeWidth="0.2" />
        <rect x={DIFFUSER[0] - 0.2} y={DIFFUSER[1] - 0.4} width="0.4" height="0.8" fill={REFUEL} className="pointer-events-none" />
      </g>

      {/* Manual defueling valve: right manifold ↔ refuel gallery */}
      <FuelLine
        points={DEFUEL_LINE}
        color={REFUEL}
        state={defuelLineLive ? "active" : "none"}
        flowing={transfer || defueling}
        tier="minor"
        dash="1 0.5"
        title={`Línea de defueling / transferencia (manifold derecho ↔ galería de carga)${
          defueling ? ` · DESCARGANDO AL CAMIÓN ${fueling.defuelFeed.kind === "pressure" ? "con las bombas" : "por succión (bypass valves)"}` : ""
        }`}
      />
      <g
        data-sensor-id="fuel-defuel-valve"
        {...controlProps(`Manual defueling valve: ${defuelOpen ? "abierta" : "cerrada"}`, () =>
          dispatch({ type: "setManualDefuelValve", open: !defuelOpen }),
        )}
      >
        <circle cx={DEFUEL_VALVE[0]} cy={DEFUEL_VALVE[1]} r="1.7" fill="transparent" />
        {/* Tapa de acceso en el borde de ataque, de fondo como las de inspección */}
        <ellipse
          cx={DEFUEL_HATCH[0]}
          cy={DEFUEL_HATCH[1]}
          rx="1.5"
          ry="0.95"
          transform={`rotate(${r2(GALLERY_ANGLE)} ${DEFUEL_HATCH[0]} ${DEFUEL_HATCH[1]})`}
          fill="none"
          stroke="#a1a1aa"
          strokeOpacity="0.45"
          strokeWidth="0.12"
          className="pointer-events-none"
        />
        {/* Manija manual, dentro de la tapa */}
        <path
          d="M -0.45 0 H 0.45"
          transform={`translate(${DEFUEL_HATCH[0]} ${DEFUEL_HATCH[1]}) rotate(${r2(GALLERY_ANGLE)})`}
          className="stroke-white pointer-events-none"
          strokeWidth="0.2"
          strokeLinecap="round"
        />
        <ShutoffValve
          x={DEFUEL_VALVE[0]}
          y={DEFUEL_VALVE[1]}
          angle={GALLERY_ANGLE}
          open={defuelOpen}
          title={`Manual defueling valve · montada en el larguero delantero derecho; la manija se opera desde su tapa del borde de ataque, justo hacia adentro del panel de carga
Une el manifold del motor con la estación de carga para defueling y transferencia en tierra
Con el camión conectado y ninguna fueling valve abierta, descarga: con bombas a presión; sin bombas, el camión aspira por las bypass valves (tanque 2, y el 1 sólo junto con el 2 por el crossfeed)
Estado: ${defuelOpen ? "ABIERTA" : "CERRADA"} (clic para ${defuelOpen ? "cerrarla" : "abrirla"})`}
        />
      </g>

      {/* Receptacle and the panel door (opens the P15 panel) */}
      {truck && <FuelTruck flow={defueling ? "out" : flows.some((flow) => flow !== 0) ? "in" : "none"} />}
      <g>
        <title>{`Fueling receptacle (carga a presión por un solo punto) · ${truck ? "manguera del camión CONECTADA" : "sin manguera (conectala con FUEL TRUCK)"}`}</title>
        <circle cx={RECEPTACLE[0]} cy={RECEPTACLE[1]} r="0.75" className="fill-sim-surface stroke-white" strokeWidth="0.2" />
        <circle cx={RECEPTACLE[0]} cy={RECEPTACLE[1]} r="0.4" fill={truck ? REFUEL : "#a1a1aa"} />
      </g>
      <g
        transform={`translate(${FUELING_PANEL_AT[0]} ${FUELING_PANEL_AT[1]})`}
        data-sensor-id="fueling-panel"
        {...controlProps("Abrir el panel de carga de combustible (P15)", onOpenPanel)}
      >
        <title>{`Test gages and fueling panel (P15) · intradós del borde de ataque derecho, al lado del receptáculo
Al abrir la puerta se energiza el panel
(Clic para abrir el panel)`}</title>
        <g transform={`rotate(${FUELING_PANEL_ANGLE})`}>
          <rect x="-2.3" y="-1.6" width="4.6" height="3.2" fill="transparent" />
          <rect x="-1.9" y="-1.2" width="3.8" height="2.4" rx="0.3" className="fill-sim-surface stroke-white transition-colors group-hover:stroke-sim-accent" strokeWidth="0.3" />
          {(["tank2", "center", "tank1"] as const).map((tank, i) => (
            <circle key={tank} cx={-1.1 + i * 1.1} cy="0" r="0.32" fill={fueling.valveLightLit[tank] ? "#3b6bff" : "#3f3f46"} />
          ))}
        </g>
        <TinyLabel x={-0.6} y={3.3} className="fill-zinc-300">
          P15
        </TinyLabel>
      </g>
    </g>
  );
}

function Vents() {
  return (
    <g data-fuel-zone="vents" className="pointer-events-none">
      {(["left", "right"] as const).map((side) => {
        const route = ventRoute(side);
        const last = route[route.length - 1];
        const [sx, sy] = ventScoop(side);
        return (
          <g key={side}>
            {/* Both channels end in the surge tank, which is open to the atmosphere through the scoop */}
            <FuelLine points={route} color={VENT} state="active" tier="fine" dash="0.5 0.45" />
            <TankPort at={route[0]} color={VENT} />
            <TankPort at={last} color={VENT} />
            <FuelLine points={mainVentRoute(side)} color={VENT} state="active" tier="fine" dash="0.5 0.45" />
            <TankPort at={mainVentRoute(side)[0]} color={VENT} />
            <TankPort at={mainVentRoute(side)[mainVentRoute(side).length - 1]} color={VENT} />
            <g transform={`translate(${sx} ${sy})`}>
              <VentScoopGlyph />
            </g>
          </g>
        );
      })}
    </g>
  );
}

/** Vent scoops with their tooltips (the vent lines themselves are not interactive). */
function VentScoops() {
  return (
    <g>
      {(["left", "right"] as const).map((side) => {
        const [sx, sy] = ventScoop(side);
        return (
          <g key={side}>
            <circle cx={sx} cy={sy} r="1.2" fill="transparent">
              <title>{`Venteo del surge tank ${side === "left" ? "izquierdo" : "derecho"}: toma NACA con flame arrestor (malla que no deja pasar una llama) en una tapa del intradós (14,7 m del eje); la válvula de alivio va en otra tapa, hacia adentro
Los canales de venteo van bajo el extradós desde cada tanque (el central a ambos surge tanks)`}</title>
            </circle>
            <VentReliefValve at={ventReliefValve(side)} side={side} />
            <circle cx={ventRoute(side)[0][0]} cy={ventRoute(side)[0][1]} r="0.9" fill="transparent">
              <title>{`Canal de venteo del tanque central → surge tank ${side === "left" ? "izquierdo" : "derecho"} (larguerillos y revestimiento superior, con válvulas de drenaje con flotante; JCT-0151 28-13). Recorrido ilustrativo`}</title>
            </circle>
            <circle cx={mainVentRoute(side)[0][0]} cy={mainVentRoute(side)[0][1]} r="0.9" fill="transparent">
              <title>{`Venteo de ascenso del tanque ${side === "left" ? "1" : "2"}: boca en la esquina interior delantera (punto alto con la nariz arriba), canal hasta el surge tank. En crucero y descenso ventea por la fuel vent float valve de la costilla 22 (JCT-0151 28-13). Recorrido ilustrativo`}</title>
            </circle>
          </g>
        );
      })}
    </g>
  );
}

function TempSensor() {
  const { state, dispatch } = useFuel();
  const t = state.fuelTempC;
  const next = TEMP_STEPS[(TEMP_STEPS.indexOf(t) + 1) % TEMP_STEPS.length] ?? TEMP_STEPS[0];
  const outOfLimits = t > 49 || t < -43;
  return (
    <g
      transform={`translate(${TEMP_SENSOR[0]} ${TEMP_SENSOR[1]})`}
      data-sensor-id="fuel-temp-sensor"
      {...controlProps(`Sensor de temperatura de combustible: ${t} °C`, () => dispatch({ type: "setFuelTemp", celsius: next }))}
    >
      <title>{`Sensor de temperatura de combustible · tanque 1, en el larguero trasero; se ve desde el hueco del tren (el único del avión: el tanque 1 es el más frío)
Temperatura: ${t} °C${outOfLimits ? " · FUERA DE LÍMITES (máx. 49 °C, mín. −43 °C, FCOM L.10.9)" : ""}
(Clic para pasar a ${next} °C)`}</title>
      <circle r="1.2" fill="transparent" />
      <circle r="0.85" className="fill-sim-surface" stroke={outOfLimits ? AMBER : "#ffffff"} strokeWidth="0.22" />
      <text y="0.05" textAnchor="middle" dominantBaseline="middle" fontSize="1" fontWeight="bold" className="pointer-events-none fill-white font-sim-sans">
        T
      </text>
    </g>
  );
}

const NGS_CYCLE: NgsStatus[] = ["operational", "degraded", "inoperative"];
const NGS_TEXT: Record<NgsStatus, string> = {
  operational: "OPERATIONAL",
  degraded: "DEGRADED",
  inoperative: "INOPERATIVE",
};

/**
 * Bleed duct from the NGS shutoff valve of the pneumatic network into the
 * ozone converter, drawn like the network ducts (the network hides its own
 * last stretch and the NGS block while this layer is on).
 */
export function NgsBleedInlet() {
  const { solution, runtimeState } = usePneumatic();
  const valveId = PNEUMATIC_NODE.ngsShutoffValve;
  const supply = solution.nodes[valveId];
  const open = runtimeState.accessories[valveId]?.open ?? false;
  const active = open && supply.energized && supply.pressurePsi > 0;
  // Under the network: its valve symbol covers the start
  const d = toPath([
    [NGS_VALVE_POSITION.x, NGS_VALVE_POSITION.y],
    [NGS_VALVE_POSITION.x, NGS_TOP_Y],
    [NGS_X, NGS_TOP_Y],
    [NGS_X, NGS_AT.ozone - NGS_BOX.ozone / 2],
  ]);
  return (
    <g className="pointer-events-none fill-none [stroke-linecap:round]">
      <path d={d} className="stroke-sim-bg" strokeWidth={LINE.major.casing} />
      <path
        d={d}
        strokeWidth={LINE.major.core}
        className={active ? undefined : "stroke-sim-line-inactive"}
        stroke={active ? getTemperatureColor(supply.temperatureC) : undefined}
      />
      {/* Del pneumatic manifold al ozone converter */}
      {active && <FlowDashes d={d} width={LINE.major.core} />}
    </g>
  );
}

/** Ram air del intercambiador y escapes al exterior. */
const RAM_AIR = "#7dd3fc";
const EXHAUST = "#d4d4d8";
/** Temperatura a la que la ram air valve regula la salida del intercambiador (47-11). */
const NGS_HX_OUT_C = 71;

/** Flecha corta de aire de enfriamiento o de escape, en horizontal (de x0 a x1), cruzando la cadena. */
function NgsAirArrow({ y, x0, x1, color, active, title }: { y: number; x0: number; x1: number; color: string; active: boolean; title: string }) {
  const dir = Math.sign(x1 - x0);
  const stroke = active ? color : IDLE;
  return (
    <g className="pointer-events-none">
      <title>{title}</title>
      <path d={`M ${x0} ${y} H ${x1 - dir * 0.35}`} stroke={stroke} strokeWidth="0.18" strokeDasharray="0.35 0.25" />
      <polygon points={`${x1 - dir * 0.45},${y - 0.3} ${x1 - dir * 0.45},${y + 0.3} ${x1},${y}`} fill={stroke} />
    </g>
  );
}

/** Caja de un componente de la cadena, a lo largo del flujo (ozone converter, intercambiador, ASM). */
function NgsBox({
  x = NGS_X,
  y,
  length,
  width = NGS_BOX_WIDTH,
  glyph,
  children,
}: {
  x?: number;
  y: number;
  length: number;
  width?: number;
  glyph: ReactNode;
  children?: ReactNode;
}) {
  return (
    <g transform={`translate(${x} ${y})`}>
      {children}
      <rect
        x={-width / 2}
        y={-length / 2}
        width={width}
        height={length}
        rx="0.3"
        className="fill-sim-surface stroke-white transition-colors group-hover:stroke-sim-accent"
        strokeWidth="0.2"
      />
      <g className="pointer-events-none">{glyph}</g>
    </g>
  );
}

/** Panal del catalizador: ozone converter. */
const OZONE_GLYPH = (
  <g fill="none" stroke="#ffffff" strokeWidth="0.1" strokeLinejoin="round" transform="scale(0.85)">
    <path d="M -0.3 -0.52 L 0 -0.69 L 0.3 -0.52 V -0.17 L 0 0 L -0.3 -0.17 Z" />
    <path d="M -0.6 0 L -0.3 -0.17 L 0 0 V 0.35 L -0.3 0.52 L -0.6 0.35 Z" />
    <path d="M 0 0 L 0.3 -0.17 L 0.6 0 V 0.35 L 0.3 0.52 L 0 0.35 Z" />
  </g>
);
/** Núcleo de flujo cruzado: intercambiador aire-aire del NGS. */
const CROSSFLOW_GLYPH = (
  <g>
    <path d="M -0.45 -1.05 H 0.45 V 1.05 H -0.45 Z" fill="none" stroke="#71717a" strokeWidth="0.08" />
    <path d="M -0.45 -1.05 L 0.45 1.05 M -0.45 1.05 L 0.45 -1.05" stroke="#ffffff" strokeWidth="0.1" />
  </g>
);
/** Haz de fibras huecas del ASM, a lo largo del flujo, en el color del NEA. */
const ASM_GLYPH = (
  <g>
    {[-0.38, 0, 0.38].map((cx) => (
      <g key={cx}>
        <path d={`M ${cx} -4.3 V 4.3`} stroke={NEA} strokeWidth="0.08" />
        <circle cx={cx} cy={-4.3} r="0.12" className="fill-sim-surface" stroke={NEA} strokeWidth="0.07" />
        <circle cx={cx} cy={4.3} r="0.12" className="fill-sim-surface" stroke={NEA} strokeWidth="0.07" />
      </g>
    ))}
  </g>
);

/** Válvula de dos posiciones de la cadena: la barra a lo largo del ducto si está abierta. */
function NgsValve({ x, y, open, title }: { x: number; y: number; open: boolean; title: string }) {
  const k = NGS_VALVE_R * 0.7;
  return (
    <g transform={`translate(${x} ${y})`}>
      <title>{title}</title>
      <circle r={NGS_VALVE_R} className="fill-sim-surface" stroke="#ffffff" strokeWidth="0.2" />
      <path d={open ? `M 0 ${-k} V ${k}` : `M ${-k} 0 H ${k}`} stroke="#ffffff" strokeWidth="0.26" strokeLinecap="round" />
    </g>
  );
}

/**
 * Cadena de acondicionamiento del NGS, la misma en los dos aviones: del aire
 * de sangrado al NEA. Termina en `NGS_NEA_OUT` (el ASM); la high flow valve
 * va sobre el tramo común de NEA y el resto de la distribución la dibuja cada
 * capa. Clic en el ASM: cicla el estado del indicador.
 */
export function NgsChain({
  operating,
  highFlow,
  status,
  onCycle,
  sensorId,
  note,
}: {
  operating: boolean;
  /** Descenso: la high flow valve abre el orificio grande. */
  highFlow: boolean;
  status: NgsStatus;
  onCycle: () => void;
  sensorId: string;
  /** Líneas propias de cada diseño para el tooltip del ASM. */
  note: string;
}) {
  const { solution } = usePneumatic();
  const bleedC = solution.nodes[PNEUMATIC_NODE.ngsShutoffValve].temperatureC;
  const next = NGS_CYCLE[(NGS_CYCLE.indexOf(status) + 1) % NGS_CYCLE.length];
  const top = (key: keyof typeof NGS_BOX) => NGS_AT[key] - NGS_BOX[key] / 2;
  const bottom = (key: keyof typeof NGS_BOX) => NGS_AT[key] + NGS_BOX[key] / 2;
  const boxLeft = NGS_X - NGS_BOX_WIDTH / 2;
  const boxRight = NGS_X + NGS_BOX_WIDTH / 2;
  const asmRight = NGS_ASM_X + NGS_ASM_WIDTH / 2;
  const lineState = operating ? "active" : "none";
  const line = (points: P[], color: string, title: string) => (
    <FuelLine points={points} color={color} state={lineState} flowing={operating} tier="minor" title={title} />
  );
  const cooled = getTemperatureColor(NGS_HX_OUT_C);
  return (
    <g data-fuel-zone="ngs">
      {line([[NGS_X, bottom("ozone")], [NGS_X, top("hx")]], getTemperatureColor(bleedC), "NGS · aire de sangrado sin ozono, por el ducto de ram air hacia el intercambiador")}
      {line([[NGS_X, bottom("hx")], [NGS_X, NGS_RETURN_Y], [NGS_ASM_X, NGS_RETURN_Y], [NGS_ASM_X, bottom("asm")]], cooled, `NGS · aire enfriado a ${NGS_HX_OUT_C} °C: overtemperature shutoff valve y filtro, y de vuelta hacia adelante al ASM`)}
      <NgsBox y={NGS_AT.ozone} length={NGS_BOX.ozone} glyph={OZONE_GLYPH}>
        <title>NGS · ozone converter: convierte por catálisis el ozono del aire de sangrado en oxígeno (protege las membranas del ASM)</title>
      </NgsBox>
      {/* Ram air de lado a lado, cortas: a los costados están el ducto del pack y el ASM */}
      <NgsAirArrow y={NGS_AT.hx} x0={boxRight + 0.6} x1={boxRight} color={RAM_AIR} active={operating} title="NGS · entrada de ram air al intercambiador (la ram air valve la modula)" />
      <NgsAirArrow y={NGS_AT.hx} x0={boxLeft} x1={boxLeft - 0.6} color={EXHAUST} active={operating} title="NGS · escape del ram air del intercambiador, al ducto de ram air" />
      <NgsBox y={NGS_AT.hx} length={NGS_BOX.hx} glyph={CROSSFLOW_GLYPH}>
        <title>{`NGS · heat exchanger aire-aire: el ram air enfría el sangrado a ${NGS_HX_OUT_C} °C`}</title>
      </NgsBox>
      <NgsValve
        x={NGS_X}
        y={NGS_AT.otsov}
        open={operating}
        title={`NGS · overtemperature shutoff valve: cierra si el aire llega demasiado caliente al ASM (termocontacto de respaldo a 138 °C) · ${operating ? "abierta" : "cerrada"}`}
      />
      <g transform={`translate(${NGS_X} ${NGS_AT.filter}) scale(0.78)`}>
        <title>NGS · filtro coalescente: retiene partículas, aceite y agua antes del ASM (presostato diferencial de filtro tapado)</title>
        <FilterGlyph clogged={false} />
      </g>
      <NgsAirArrow y={NGS_AT.asm} x0={asmRight} x1={asmRight + 1.15} color={EXHAUST} active={operating} title="NGS · escape del ASM: aire enriquecido en oxígeno, CO₂ y agua, al ducto de ram air" />
      <g data-sensor-id={sensorId} {...controlProps(`Nitrogen generation system: ${NGS_TEXT[status]}`, onCycle)}>
        <NgsBox x={NGS_ASM_X} y={NGS_AT.asm} length={NGS_BOX.asm} width={NGS_ASM_WIDTH} glyph={ASM_GLYPH}>
          <title>{`NGS · air separation module (membranas de fibra hueca): el aire entra por atrás y sale como NEA por adelante; el aire enriquecido en oxígeno sale por el costado
${note}
Estado: ${operating ? "FUNCIONANDO" : "apagado"}
Indicador: ${NGS_TEXT[status]} (clic para pasar a ${NGS_TEXT[next]})`}</title>
          <rect x={-NGS_ASM_WIDTH / 2 - 0.4} y={-NGS_BOX.asm / 2 - 0.4} width={NGS_ASM_WIDTH + 0.8} height={NGS_BOX.asm + 0.8} fill="transparent" />
        </NgsBox>
      </g>
      <NgsValve
        x={NEA_DOWN_X}
        y={NGS_AT.hfv}
        open={operating}
        title={`NGS · high flow valve: caudal bajo en ascenso y crucero, alto en descenso · ${operating ? (highFlow ? "CAUDAL ALTO" : "caudal bajo") : "sin caudal"}`}
      />
      {/* Rótulo arriba, junto al ozone converter: a los costados de las columnas no hay lugar */}
      <TinyLabel x={boxRight + 0.5} y={NGS_AT.ozone + 0.7} anchor="start">
        NGS
      </TinyLabel>
    </g>
  );
}

/** Check valve, arrestallamas y manguera dieléctrica del tramo común de NEA (los dos aviones). */
export function NeaWellEquipment() {
  return (
    <>
      <CheckValveGlyph x={NGS_NEA_CHECK[0]} y={NGS_NEA_CHECK[1]} angle={90} />
      <g transform={`translate(${NEA_ARRESTOR[0]} ${NEA_ARRESTOR[1]})`}>
        <title>Arrestallamas de la línea de NEA (panal), pozo del tren principal izquierdo</title>
        <rect x="-0.7" y="-0.9" width="1.4" height="1.8" rx="0.2" className="fill-sim-surface" stroke="#ffffff" strokeWidth="0.2" />
        <path d="M -0.7 -0.3 H 0.7 M -0.7 0.3 H 0.7 M 0 -0.9 V 0.9" stroke="#ffffff" strokeWidth="0.1" />
      </g>
      <g transform={`translate(${NEA_HOSE[0]} ${NEA_HOSE[1]})`}>
        <title>Manguera dieléctrica de la línea de NEA (protección de los tanques contra rayos), pozo del tren izquierdo</title>
        <rect x="-1.1" y="-0.55" width="2.2" height="1.1" rx="0.5" className="fill-sim-surface" stroke="#ffffff" strokeWidth="0.18" />
        <path d="M -0.8 0 Q -0.6 -0.35 -0.4 0 T 0 0 T 0.4 0 T 0.8 0" fill="none" stroke="#ffffff" strokeWidth="0.12" />
      </g>
    </>
  );
}

/** Pasamuros de la línea de NEA en el larguero trasero. */
export function NeaSparFitting({ at }: { at: P }) {
  return (
    <g transform={`translate(${at[0]} ${at[1]})`}>
      <title>Pasamuros de la línea de NEA en el larguero trasero (pared delantera del pozo del tren)</title>
      <rect x="-0.6" y="-0.6" width="1.2" height="1.2" className="fill-sim-surface" stroke="#ffffff" strokeWidth="0.2" />
    </g>
  );
}

/** Tobera de descarga del NEA, apuntando hacia adelante. */
export function NeaNozzle({ at, operating, title }: { at: P; operating: boolean; title: string }) {
  return (
    <g transform={`translate(${at[0]} ${at[1]}) rotate(90)`}>
      <title>{title}</title>
      <polygon points="0.6,-0.7 0.6,0.7 -0.35,0" className="fill-sim-surface stroke-white" strokeWidth="0.14" strokeLinejoin="round" />
      <polygon points="0.42,-0.36 0.42,0.36 -0.08,0" fill={operating ? NEA : IDLE} />
    </g>
  );
}

function NgsModule() {
  const { state, indications, dispatch } = useFuel();
  const operating = indications.ngs.operating;
  const next = NGS_CYCLE[(NGS_CYCLE.indexOf(state.ngsStatus) + 1) % NGS_CYCLE.length];
  const nea: P[] = [...NEA_WELL_ROUTE, [NEA_UP_X, NEA_NOZZLE[1] + NEA_NOZZLE_BASE]];
  return (
    <g data-fuel-zone="ngs-distribution">
      <FuelLine
        points={nea}
        color={NEA}
        state={operating ? "active" : "none"}
        flowing={operating}
        tier="fine"
        dash="0.8 0.5"
        title="NEA: por el pozo del tren izquierdo y el larguero trasero hasta su tobera en el tanque central"
      />
      <NeaWellEquipment />
      <NeaSparFitting at={NEA_SPAR_FITTING} />
      <NeaNozzle
        at={NEA_NOZZLE}
        operating={operating}
        title="Tobera de descarga del NEA en el tanque central (ubicación estimada): lejos de la entrada del venteo, para que el NEA barra el espacio libre del tanque antes de salir"
      />
      <NgsChain
        operating={operating}
        highFlow={state.flightPhase === "DESCENT"}
        status={state.ngsStatus}
        onCycle={() => dispatch({ type: "setNgsStatus", status: next })}
        sensorId="fuel-ngs"
        note={`Funciona en vuelo, desde después del despegue hasta el aterrizaje (FCOM 12.20.1); en tierra está apagado y su shutoff valve cerrada
Se apaga con un motor parado, fuego o humo en bodegas o cabina, sobretemperatura del pack izquierdo o la fueling valve del central abierta`}
      />
    </g>
  );
}

function NgsIndicatorMarker({ onOpen }: { onOpen: () => void }) {
  const { state } = useFuel();
  const color = state.ngsStatus === "operational" ? "#22c55e" : state.ngsStatus === "degraded" ? "#3b6bff" : AMBER;
  return (
    <>
      <SignalLine points={NGS_SIGNAL_ROUTE} title="Señal del controlador del NGS a su indicador de operabilidad (eléctrica)" />
      <g
        transform={`translate(${NGS_INDICATOR_AT[0]} ${NGS_INDICATOR_AT[1]})`}
        data-sensor-id="ngs-indicator"
        {...controlProps("Abrir el indicador del NGS", onOpen)}
      >
        <title>{`Indicador de operabilidad del NGS · hueco del tren principal derecho, junto al panel P28
Luz: ${NGS_TEXT[state.ngsStatus]}
(Clic para abrir el indicador)`}</title>
        <rect x="-1.9" y="-1.6" width="3.8" height="3.2" fill="transparent" />
        <rect x="-1.5" y="-1" width="3" height="2" rx="0.3" className="fill-sim-surface stroke-white transition-colors group-hover:stroke-sim-accent" strokeWidth="0.25" />
        <circle r="0.45" fill={color} />
        <TinyLabel x={-1.9} y={0} anchor="end" className="fill-zinc-300">
          NGS
        </TinyLabel>
      </g>
    </>
  );
}

/** Water scavenge ejectors: jet pumps driven by the boost pumps (no controls). */
function WaterEjectors() {
  const { indications } = useFuel();
  return (
    <g>
      {WATER_EJECTORS.map((ejector) => {
        const { id, tank, pumps, at } = ejector;
        const active = pumps.some((pump) => indications.pumps[pump].operating);
        const lines = waterEjectorLines(ejector);
        return (
          <g key={id}>
            <FuelLine points={lines.motive} state={active ? "pressure" : "none"} flowing={active} tier="fine" title="Caudal motriz del eyector: derivación de la descarga de la bomba a la tobera" />
            <FuelLine points={lines.suction} state={active ? "suction" : "none"} flowing={active} tier="fine" title="Succión del eyector: toma de agua en el punto bajo del tanque" />
            <TankPort at={lines.suctionPort} color={active ? FUEL : IDLE} />
            <FuelLine points={lines.outlet} state={active ? "suction" : "none"} flowing={active} tier="fine" title="Descarga del eyector: agua y combustible a la entrada de las bombas" />
            {lines.outletPort && <TankPort at={lines.outletPort} color={active ? FUEL : IDLE} />}
            <g transform={`translate(${at[0]} ${at[1]}) rotate(${at[0] < 380 ? 180 : 0})`}>
              <title>{`Water scavenge ejector · ${tank === "center" ? "tanque central" : `tanque ${tank === "tank1" ? "1" : "2"}`}, larguero trasero (JCT-0151 28-22)
Jet pump movida por ${pumps.length > 1 ? "las bombas del tanque" : `la bomba ${PUMPS[pumps[0]].label}`}: toma el agua del punto bajo y la descarga en la entrada de las bombas
Estado: ${active ? "FUNCIONANDO" : "detenido (sin bombas)"}`}</title>
              <circle r="1.7" fill="transparent" />
              <JetPumpGlyph active={active} />
            </g>
          </g>
        );
      })}
    </g>
  );
}

/** Pendiente media de la cuerda del ala (larguero delantero 0,501 y trasero 0,382 m/m): orienta las tapas con la envergadura. */
const WING_PANEL_ANGLE = (Math.atan(0.44) * 180) / Math.PI;
/**
 * Tapas de inspección del intradós, las mismas en los dos aviones (son de la
 * estructura): sólo de fondo, como parte del contorno del avión.
 */
export function AccessDoors() {
  return (
    <g fill="none" stroke="#a1a1aa" strokeOpacity="0.3" strokeWidth="0.12">
      {ACCESS_DOOR_STATIONS.flatMap(({ s, impactResistant }) =>
        ([-1, 1] as const).map((sign) => {
          const [x, y] = accessDoorAt(sign * s);
          return (
            <ellipse
              key={`${sign}-${s}`}
              cx={x}
              cy={y}
              rx={ACCESS_DOOR_HALF.rx}
              ry={ACCESS_DOOR_HALF.ry}
              transform={`rotate(${r2(sign * WING_PANEL_ANGLE)} ${x} ${y})`}
              strokeOpacity={impactResistant ? 0.45 : undefined}
              strokeWidth={impactResistant ? 0.2 : undefined}
              className={impactResistant ? undefined : "pointer-events-none"}
              fill={impactResistant ? "transparent" : undefined}
            >
              {impactResistant && (
                <title>Tapa de inspección resistente a impactos (impact resistant door) · sobre el tren principal: protege el tanque de objetos que levantan las ruedas o de una cubierta que revienta</title>
              )}
            </ellipse>
          );
        }),
      )}
    </g>
  );
}

/** Sump drains, measuring sticks and FQIS tank units: static equipment with its tooltip. */
function TankEquipment() {
  return (
    <g>
      {SUMP_DRAINS.map(({ name, at }) => (
        <g key={name} transform={`translate(${at[0]} ${at[1]})`}>
          <title>{`Sump drain valve · ${name} (JCT-0151 28-11): purga de agua y sedimentos desde el intradós`}</title>
          <circle r="0.9" fill="transparent" />
          <circle r="0.6" className="fill-sim-surface stroke-white" strokeWidth="0.14" />
          <path d="M -0.3 -0.18 H 0.3 L 0 0.3 Z" fill="#e4e4e7" />
        </g>
      ))}
      {MEASURING_STICKS.map(({ name, at }) => (
        <g key={name} transform={`translate(${at[0]} ${at[1]})`}>
          <title>{`Fuel measuring stick · ${name} (FCOM 12.10.8): varilla magnética en una tapa del intradós; posición a lo largo del ala estimada`}</title>
          <circle r="0.8" fill="transparent" />
          <circle r="0.45" className="fill-sim-surface stroke-white" strokeWidth="0.14" />
          <path d="M 0 -0.3 V 0.3" className="stroke-zinc-300" strokeWidth="0.12" />
        </g>
      ))}
      {FQIS_UNITS.map(([x, y], i) => (
        <g key={i} transform={`translate(${x} ${y})`}>
          <title>Tank unit (sonda capacitiva) del FQIS: 12 por tanque principal y 8 en el central (JCT-0151 28-41); Boeing no publica su posición: repartidas a lo largo del tanque</title>
          <circle r="0.9" fill="transparent" />
          <ProbeGlyph />
        </g>
      ))}
      {FQIS_COMPENSATORS.map(({ name, at }) => (
        <g key={name} transform={`translate(${at[0]} ${at[1]})`}>
          <title>{`Compensador del FQIS · ${name}: sonda siempre sumergida en el punto bajo, corrige la medición por la constante dieléctrica del combustible (JCT-0151 28-41)`}</title>
          <circle r="0.9" fill="transparent" />
          <ProbeGlyph compensator />
        </g>
      ))}
    </g>
  );
}

/** Color de las líneas hidráulicas que entran a los intercambiadores. */
/** Sistema hidráulico (externo al combustible): amarillo, distinto del gris de las líneas inactivas. */
const HYDRAULIC = "#fde047";

/**
 * Intercambiador de calor combustible-hidráulico en el fondo de un tanque
 * principal: el fluido de retorno de las bombas hidráulicas lo atraviesa y
 * calienta el combustible. Las dos líneas salen hacia atrás por el larguero
 * trasero, al hueco del tren.
 */
export function HydraulicHeatExchanger({ side, tankName }: { side: FeedSide; tankName: string }) {
  const [x, y] = hydraulicHeatExchangerAt(side);
  const system = side === "left" ? "A" : "B";
  const spar = rearSparY(HYD_HX_S);
  return (
    <g>
      {[-0.45, 0.45].map((dx) => (
        <path key={dx} d={`M ${r2(x + dx)} ${r2(y + 0.65)} V ${r2(spar + 0.2)}`} stroke={HYDRAULIC} strokeWidth="0.22" strokeDasharray="0.6 0.35" className="pointer-events-none" />
      ))}
      <g transform={`translate(${x} ${y})`}>
        <title>{`Intercambiador de calor hidráulico · sistema ${system}, en el fondo del ${tankName} (FCOM 13.20.3)
El fluido de las bombas hidráulicas se enfría con el combustible y lo calienta
En tierra hacen falta 760 kg en el ${tankName} para operar la bomba eléctrica (EMDP) del sistema ${system}: ~30 cm de combustible sobre el intercambiador. En vuelo no hay restricción
Estación a lo largo del ala estimada`}</title>
        <rect x="-1.45" y="-0.65" width="2.9" height="1.3" rx="0.3" className="fill-sim-surface stroke-white" strokeWidth="0.18" />
        {/* Serpentín del fluido hidráulico; el sistema (A/B) va en el tooltip */}
        <path
          d="M -1.1 0.3 H -0.9 V -0.3 H -0.45 V 0.3 H 0 V -0.3 H 0.45 V 0.3 H 0.9 V -0.3 H 1.1"
          fill="none"
          stroke={HYDRAULIC}
          strokeWidth="0.13"
          strokeLinejoin="round"
          className="pointer-events-none"
        />
      </g>
    </g>
  );
}

/**
 * Válvula de alivio de presión del surge tank: en su propia tapa del
 * intradós, un poco hacia adentro de la toma NACA (foto del video). Abre si
 * el flame arrestor se tapa y queda abierta hasta que se la repone en tierra.
 */
export function VentReliefValve({ at, side, title }: { at: P; side: FeedSide; title?: string }) {
  return (
    <g transform={`translate(${at[0]} ${at[1]})`}>
      <title>
        {title ??
          `Pressure relief valve del surge tank ${side === "left" ? "izquierdo" : "derecho"}: en su propia tapa del intradós, hacia adentro de la toma NACA
Protege el tanque si se tapa el flame arrestor del venteo; una vez que abre queda abierta hasta que la reponen en tierra
(Si el avión tiene esta válvula, tiene flame arrestor)`}
      </title>
      {/* Su tapa ovalada doble, de fondo, con el eje mayor sobre la envergadura */}
      <g transform={`rotate(${r2((side === "left" ? -1 : 1) * WING_PANEL_ANGLE)})`} fill="none" stroke="#a1a1aa" strokeOpacity="0.3" strokeWidth="0.12" className="pointer-events-none">
        <ellipse rx="2.4" ry="1.15" />
        <ellipse rx="1.75" ry="0.72" />
      </g>
      <circle r="1" fill="transparent" />
      <ellipse rx="0.85" ry="0.6" className="fill-sim-surface stroke-white" strokeWidth="0.16" />
      <circle r="0.3" fill={VENT} />
    </g>
  );
}

/**
 * Equipos de la estructura relacionados con el combustible, los mismos en los
 * dos aviones: la FQPU, los inclinómetros y el punto de puesta a tierra del
 * hueco del tren, y el mástil de drenaje de la camisa de la línea del APU.
 */
export function AirframeFuelEquipment({ apuLineX }: { apuLineX: number }) {
  const mastX = apuLineX + 2.4;
  return (
    <g>
      <EquipmentBox
        at={FQPU_AT}
        width={3.2}
        height={2}
        title={`Fuel quantity processor unit (FQPU) · bahía electrónica delantera, debajo de la columna de control del comandante
Recibe las 32 sondas (tank units) y los 3 compensadores del FQIS, calcula la masa de cada tanque y la manda al display (vía DEU), a la FMC y al panel de carga P15
Con una falla que degrada la precisión más de 5 % deja en blanco la indicación de ese tanque`}
      >
        <ProcessorGlyph />
      </EquipmentBox>
      {INCLINOMETERS.map(({ axis, at }) => (
        <g key={axis} transform={`translate(${at[0]} ${at[1]})`}>
          <title>{`Inclinómetro de ${axis === "pitch" ? "cabeceo" : "alabeo"} · pared delantera del hueco del tren, junto al reservorio hidráulico
Con las varillas de medición: corrige la lectura por la actitud del avión en tierra (posición en la pared estimada)`}</title>
          <circle r="1.2" fill="transparent" />
          <g transform={axis === "pitch" ? "rotate(90)" : undefined}>
            <rect x="-1.1" y="-0.45" width="2.2" height="0.9" rx="0.45" className="fill-sim-surface stroke-white" strokeWidth="0.14" />
            <path d="M -0.7 -0.05 Q 0 0.35 0.7 -0.05" fill="none" className="stroke-zinc-400" strokeWidth="0.1" />
            <circle cy="0.12" r="0.18" fill="#ffffff" />
          </g>
        </g>
      ))}
      <g transform={`translate(${BONDING_POINT[0]} ${BONDING_POINT[1]})`}>
        <title>Punto de puesta a tierra (earth bonding point) · dentro del hueco del tren derecho, junto a la rueda: el camión se conecta acá antes de acoplar la manguera, para que no salte una chispa entre la boquilla y el receptáculo</title>
        <circle r="1.1" fill="transparent" />
        <circle r="0.85" className="fill-sim-surface stroke-white" strokeWidth="0.16" />
        <path d="M 0 -0.5 V -0.05 M -0.45 -0.05 H 0.45 M -0.28 0.17 H 0.28 M -0.12 0.39 H 0.12" fill="none" stroke="#e4e4e7" strokeWidth="0.12" strokeLinecap="round" />
      </g>
      <g>
        <title>APU shroud drain and hydraulic reservoir vent: mástil detrás del hueco del tren. Por acá sale cualquier pérdida de la línea del APU que junta su camisa; si gotea combustible, hay que reportarlo</title>
        <path d={`M ${apuLineX} ${DRAIN_MAST_Y} H ${r2(mastX - 0.4)}`} stroke={IDLE} strokeWidth="0.18" strokeDasharray="0.4 0.3" />
        <path
          d={`M ${mastX} ${r2(DRAIN_MAST_Y - 1.2)} C ${r2(mastX + 0.55)} ${r2(DRAIN_MAST_Y - 0.6)} ${r2(mastX + 0.45)} ${r2(DRAIN_MAST_Y + 0.7)} ${mastX} ${r2(DRAIN_MAST_Y + 1.3)} C ${r2(mastX - 0.45)} ${r2(DRAIN_MAST_Y + 0.7)} ${r2(mastX - 0.55)} ${r2(DRAIN_MAST_Y - 0.6)} ${mastX} ${r2(DRAIN_MAST_Y - 1.2)} Z`}
          className="fill-sim-surface stroke-white"
          strokeWidth="0.15"
        />
        <circle cx={mastX} cy={DRAIN_MAST_Y} r="1.5" fill="transparent" />
      </g>
    </g>
  );
}

// ---------------------------------------------------------------------------
// Layers

/** Tank contents and structure, vents and refuel lines: under the other layers. */
export function FuelSystemUnderLayer({ bleedShown }: { bleedShown: boolean }) {
  return (
    <g data-layer="fuel-under" className="select-none">
      {bleedShown && <NgsBleedInlet />}
      <TankShape tank="tank1" />
      <TankShape tank="center" />
      <TankShape tank="tank2" />
      <TankStructure />
      <Vents />
    </g>
  );
}

/** Lines, pumps, valves and controls: drawn on top of everything. */
export function FuelSystemLayer({
  onOpenFuelingPanel,
  onOpenNgsIndicator,
}: {
  onOpenFuelingPanel: () => void;
  onOpenNgsIndicator: () => void;
}) {
  return (
    <g data-layer="fuel" className="select-none" aria-label="Sistema de combustible">
      <AccessDoors />
      <FuelCasingLayer>
        <TankValves />
        <TankEquipment />
        <WaterEjectors />
        <VentScoops />
        <FuelingStation onOpenPanel={onOpenFuelingPanel} />
        <Scavenge />
        <ManifoldLines />
        <ApuSupply />
        <EngineSupply engine="eng1" />
        <EngineSupply engine="eng2" />
        <CrossfeedValve />
        {(Object.keys(PUMP_AT) as PumpId[]).map((pump) => (
          <PumpControl key={pump} pump={pump} />
        ))}
        <TempSensor />
        <HydraulicHeatExchanger side="left" tankName="tanque 1" />
        <HydraulicHeatExchanger side="right" tankName="tanque 2" />
        <AirframeFuelEquipment apuLineX={APU_FUEL_LINE[2][0]} />
        <NgsModule />
        <NgsIndicatorMarker onOpen={onOpenNgsIndicator} />
        <TankLabel tank="tank1" />
        <TankLabel tank="center" />
        <TankLabel tank="tank2" />
      </FuelCasingLayer>
    </g>
  );
}

// ---------------------------------------------------------------------------
// Popovers

/** P15 opened from its door: opening the door powers the panel (FCOM 12.10.8). */
export function FuelingPanelPopover({
  svgRef,
  view,
  onClose,
}: {
  svgRef: RefObject<SVGSVGElement | null>;
  view: PlanView;
  onClose: () => void;
}) {
  return (
    <PlanViewPopover
      svgRef={svgRef}
      view={view}
      anchor={FUELING_PANEL_AT}
      anchorHalfWidth={2.3}
      title="TEST GAGES & FUELING · P15"
      location="R WING LEADING EDGE"
      ariaLabel="Test gages and fueling panel (P15)"
      closeLabel="Cerrar el panel de carga"
      size={FUELING_PANEL_SIZE}
      onClose={onClose}
    >
      <FuelingDoor />
      <FuelingPanel />
    </PlanViewPopover>
  );
}

/**
 * Opening the popover opens the panel door, which powers the panel. Closing it
 * leaves the door open while a fueling valve switch is OPEN (the refueling
 * goes on and the lines can be seen); with every switch CLOSED it shuts.
 */
function FuelingDoor() {
  const { dispatch } = useFuel();
  useEffect(() => {
    dispatch({ type: "setFuelingDoor", open: true });
    return () => dispatch({ type: "leaveFuelingPanel" });
  }, [dispatch]);
  return null;
}

export function NgsIndicatorPopover({
  svgRef,
  view,
  onClose,
}: {
  svgRef: RefObject<SVGSVGElement | null>;
  view: PlanView;
  onClose: () => void;
}) {
  return (
    <PlanViewPopover
      svgRef={svgRef}
      view={view}
      anchor={NGS_INDICATOR_AT}
      anchorHalfWidth={1.9}
      title="NGS INDICATOR"
      location="R MAIN WHEEL WELL"
      ariaLabel="Nitrogen generation system indicator"
      closeLabel="Cerrar el indicador del NGS"
      size={NGS_INDICATOR_SIZE}
      onClose={onClose}
    >
      <NgsIndicator />
    </PlanViewPopover>
  );
}
