"use client";

// Sistema de combustible del TP5 (alternativa B) en la vista en planta, con el
// mismo lenguaje visual que la capa del avión original (fuel-system-layer.tsx,
// de donde se reutilizan los glifos). La geometría sale del esquema del TP5
// (scripts/esquema_sistema.py, figura 2.5.1), que usa este mismo marco de
// coordenadas: s = distancia al eje, c = distancia desde la nariz, en metros.
// Los largueros son los del simulador; las posiciones de los componentes,
// relativas a ellos, son las del TP:
//   - celda colectora del eje a la costilla 5 (4,74 m), clapetas en la 5
//   - bombas 1A/1B y 2A/2B a 0,9 y 1,6 m sobre el larguero trasero del cajón
//     central, colector 0,82 m delante del larguero, retención de succión
//     entre ellas, crossfeed junto al eje (el TP lo pone en el eje; acá va
//     a un lado de la pared que separa los tanques interiores)
//   - línea al motor por detrás del larguero delantero hasta la válvula de
//     corte a 5,3 m, afuera del pilón
//   - costilla estanca a 8,0 m con dos válvulas de transferencia, detectores
//     de nivel a 6,9 m
//   - receptáculo de carga a 7,7 m en el ala derecha, troncal pegada al
//     larguero delantero, válvulas de carga a 7,5 m (interior) y 8,5 m
//     (exterior), válvula de descarga en tierra a 3,9 m
//   - venteo de ascenso y de picada al tanque de alivio, toma NACA a 15 m

import type { RefObject } from "react";
import { useEffect } from "react";
import { useFuelTp5 } from "../simulation/fuel-tp5/fuel-tp5-context";
import {
  ENGINE_SIDE,
  TP5_DETECTOR,
  TP5_PUMPS,
  TP5_TANK_CAPACITY_KG,
  TP5_TANK_INFO,
  TP5_TRANSFER,
  XFER_START_KG,
  type FeedKind,
  type FeedSide,
  type FuelSystemTp5State,
  type FuelTp5Indications,
  type Tp5DetectorId,
  type Tp5MotorValveId,
  type Tp5PumpId,
  type Tp5TankId,
  type Tp5TransferValveId,
} from "../simulation/fuel-tp5/fuel-system-tp5";
import type { NgsStatus } from "../simulation/fuel/fuel-system";
import type { EngineId } from "../simulation/fire/fire-protection";
import {
  AccessDoors,
  AirframeFuelEquipment,
  CheckValveGlyph,
  ENGINE_CORE_ROUTE,
  ENGINE_PUMP_INLET,
  EngineFuelCircuit,
  FAILED,
  FEED_TEXT,
  FuelCasingLayer,
  FUEL,
  FuelLine,
  HydraulicHeatExchanger,
  IDLE,
  FLAPPER_SCALE,
  FlapperGlyph,
  JET_PUMP_HALF_LENGTH,
  JetPumpGlyph,
  ProbeGlyph,
  probeStations,
  NEA,
  NgsBleedInlet,
  NgsChain,
  FUELING_PANEL_ANGLE,
  FUELING_PANEL_AT,
  NEA_NOZZLE,
  NEA_NOZZLE_BASE,
  NEA_UP_X,
  NEA_WELL_ROUTE,
  NEA_WELL_Y,
  NeaNozzle,
  NeaSparFitting,
  NeaWellEquipment,
  RECEPTACLE,
  RECEPTACLE_S,
  PumpGlyph,
  REFUEL,
  SolenoidValveGlyph,
  VentReliefValve,
  VentScoopGlyph,
  SystemTerminal,
  TankPort,
  VENT,
} from "./fuel-system-layer";
import { Tp5FuelingPanel, TP5_FUELING_PANEL_SIZE } from "./panels/tp5-fueling-panel";
import { AMBER, controlProps, mirrorX, ShutoffValve, TinyLabel, type P } from "./plan-view-glyphs";
import { PlanViewPopover, type PlanView } from "./plan-view-popover";
import {
  frontSparC,
  L,
  midChordC,
  rearSparC,
  RIB22,
  RIB25,
  RIB5,
  SIDE_OF_BODY,
  U,
  wingBox,
  Y,
} from "./wing-geometry";

// ---------------------------------------------------------------------------
// Geometría

// Largueros y costillas: los mismos que la capa del original (./wing-geometry, decisión 26 del TP5)
const SPLIT = 8.0;
const r2 = (n: number) => Math.round(n * 100) / 100;
const onSide = (side: FeedSide, [x, y]: P): P => (side === "left" ? [x, y] : [mirrorX(x), y]);
const mirrorAll = (side: FeedSide, points: P[]) => points.map((p) => onSide(side, p));

/** Recorrido paralelo al larguero delantero, a `dc` m detrás de él, con el quiebre del costado del fuselaje. */
function frontRoute(s0: number, s1: number, dc: number): P[] {
  const knots = [s0, ...(Math.min(s0, s1) < SIDE_OF_BODY && SIDE_OF_BODY < Math.max(s0, s1) ? [SIDE_OF_BODY] : []), s1];
  return knots.map((s) => L(s, frontSparC(s) + dc));
}


const TANK_SHAPES: Record<Tp5TankId, P[]> = {
  inner1: wingBox(0, SPLIT),
  outer1: wingBox(SPLIT, RIB22),
  inner2: mirrorAll("right", wingBox(0, SPLIT)),
  outer2: mirrorAll("right", wingBox(SPLIT, RIB22)),
};
const SURGE_SHAPE = wingBox(RIB22, RIB25);

// Celda colectora: bombas y colector en el cajón central (relativos al larguero trasero, como en el TP)
const C_MANIFOLD = rearSparC(0) - 0.82;
/** Bombas pegadas al larguero trasero, a la misma distancia que las centrales del original (1,6 unidades del plano). */
const C_PUMPS = rearSparC(0) - 1.6 / U;
const S_PUMP = { a: 0.9, b: 1.6 };
const S_BYPASS = (S_PUMP.a + S_PUMP.b) / 2;
const S_APU_TEE = S_PUMP.a + 0.18;
const PUMP_AT: Record<Tp5PumpId, P> = {
  p1a: L(S_PUMP.a, C_PUMPS),
  p1b: L(S_PUMP.b, C_PUMPS),
  p2a: onSide("right", L(S_PUMP.a, C_PUMPS)),
  p2b: onSide("right", L(S_PUMP.b, C_PUMPS)),
};
// Crossfeed a un costado de la pared del eje (como en el original, del lado
// derecho): el caño del colector izquierdo atraviesa la pared con un pasamuros
// y la válvula queda dentro del tanque interior 2, no en la pared
const S_CROSSFEED = 0.55;
const CROSSFEED_VALVE: P = onSide("right", L(S_CROSSFEED, C_MANIFOLD));
const BYPASS_MOUTH = L(S_BYPASS, C_MANIFOLD - 0.8);
const BYPASS_CHECK = L(S_BYPASS, C_MANIFOLD - 0.38);
// Eyector en la fila de las bombas, pegado al eje: descarga directo en la
// entrada de la bomba A
const S_EJECTOR = 0.38;
const C_EJECTOR = C_PUMPS;
const EJECTOR = L(S_EJECTOR, C_EJECTOR);
/** Medio largo del símbolo en m (escala compartida con el original). */
const EJECTOR_HALF_S = JET_PUMP_HALF_LENGTH / U;
// Caudal motriz desde la bajada de la bomba A (aguas abajo de su retención):
// cada eyector queda atado a su lado, sin importar dónde esté el crossfeed.
// Va hacia el eje por delante del eyector y entra a la tobera del lado del eje
const C_MOTIVE_TAP = C_EJECTOR - 0.3;
const EJECTOR_MOTIVE: P[] = [
  L(S_PUMP.a, C_MOTIVE_TAP),
  L(0.2, C_MOTIVE_TAP),
  L(0.2, C_EJECTOR),
  L(S_EJECTOR - EJECTOR_HALF_S, C_EJECTOR),
];
// Succión de agua en el punto bajo de la celda colectora, hacia adelante
const EJECTOR_SUCTION_PORT = L(S_EJECTOR - 0.03, C_EJECTOR - 0.14);
const EJECTOR_SUCTION: P[] = [EJECTOR_SUCTION_PORT, L(S_EJECTOR - 0.03, C_EJECTOR)];
// Descarga corta del difusor hacia la entrada de la bomba A
const EJECTOR_OUTLET_PORT = L(S_EJECTOR + EJECTOR_HALF_S + 0.15, C_EJECTOR);
const EJECTOR_OUTLET: P[] = [L(S_EJECTOR + EJECTOR_HALF_S, C_EJECTOR), EJECTOR_OUTLET_PORT];

// Línea al motor: del extremo exterior del colector, por detrás del larguero delantero, a la válvula de corte
const S_SPAR_VALVE = 5.3;
const S_DEFUEL = 3.9;
// Separada de la troncal de carga para que la válvula de descarga en tierra entre holgada entre las dos
const FEED_DC = 0.7;
const SPAR_VALVE = L(S_SPAR_VALVE, frontSparC(S_SPAR_VALVE) - 0.2);
const FEED_TO_TEE: P[] = [L(S_PUMP.b, C_MANIFOLD), ...frontRoute(S_PUMP.b, S_DEFUEL, FEED_DC)];
/** Along the band to 5,1 m, a short run outboard and a square turn forward to the valve (no acute bend). */
const FEED_BAND_END_S = 5.1;
const TEE_TO_SPAR: P[] = [
  ...frontRoute(S_DEFUEL, FEED_BAND_END_S, FEED_DC),
  L(S_SPAR_VALVE, frontSparC(FEED_BAND_END_S) + FEED_DC),
  SPAR_VALVE,
];
// En el motor, el mismo circuito que el original (EngineFuelCircuit): la línea
// del pilón llega a la bomba del motor
const ENGINE_FUEL_LINE_X = 309;
const STRUT_LINE: P[] = [SPAR_VALVE, [SPAR_VALVE[0], 250], [ENGINE_FUEL_LINE_X, 244.5]];
const ENGINE_LINE: P[] = [...STRUT_LINE, ...ENGINE_CORE_ROUTE];

/** Válvula de corte del motor (componente 5), compartida con la capa de fuego. */
export const tp5SparValveAt = (engine: EngineId): P => onSide(ENGINE_SIDE[engine], SPAR_VALVE);
/** Línea de la válvula de corte al motor, compartida con la capa de fuego. */
export const tp5EngineFuelLine = (engine: EngineId): P[] => mirrorAll(ENGINE_SIDE[engine], ENGINE_LINE);

// APU: del colector izquierdo hacia atrás, válvula de corte (componente 8) y por el fuselaje al cono de cola
const C_APU = 19.7;
/** Válvula de corte del APU, compartida con la capa de fuego. */
export const TP5_APU_FUEL_SHUTOFF_VALVE_AT: P = L(0.8, C_APU);
const APU_TAP: P[] = [L(S_APU_TEE, C_MANIFOLD), L(S_APU_TEE, C_APU), TP5_APU_FUEL_SHUTOFF_VALVE_AT];
/** Línea del APU desde la válvula de corte, compartida con la capa de fuego. */
export const TP5_APU_FUEL_LINE: P[] = [TP5_APU_FUEL_SHUTOFF_VALVE_AT, L(0.35, C_APU), [375.6, Y(C_APU)], [375.6, 499.7]];

// Transferencia: válvulas (9) en la costilla estanca y detectores de nivel (10)
const TRANSFER_AT: Record<Tp5TransferValveId, P> = {
  xfer1a: L(SPLIT, midChordC(SPLIT, 0.57)),
  xfer1b: L(SPLIT, midChordC(SPLIT, 0.8)),
  xfer2a: onSide("right", L(SPLIT, midChordC(SPLIT, 0.57))),
  xfer2b: onSide("right", L(SPLIT, midChordC(SPLIT, 0.8))),
};
/** Largo de cada tramo de cañería a los lados de la válvula de transferencia. */
const XFER_STUB = 2.5;
const S_DETECTOR = 6.9;
const DETECTOR_AT: Record<Tp5DetectorId, P> = {
  det1a: L(S_DETECTOR, midChordC(S_DETECTOR, 0.62)),
  det1b: L(S_DETECTOR, midChordC(S_DETECTOR, 0.85)),
  det2a: onSide("right", L(S_DETECTOR, midChordC(S_DETECTOR, 0.62))),
  det2b: onSide("right", L(S_DETECTOR, midChordC(S_DETECTOR, 0.85))),
};

// Carga y descarga: receptáculo (11) en el ala derecha, troncal, válvulas de carga (12), descarga en tierra (13)
/**
 * Troncal de carga detrás de los venteos de ascenso, como la galería del
 * original: sobre el central pegada al larguero delantero, por delante de la
 * cadena del NGS, y entre 2,4 y 2,8 m baja a 0,25 m, antes de la boca del
 * venteo de ascenso interior.
 */
const REFUEL_DC = 0.25;
const REFUEL_CENTER_DC = 0.06;
const TRUNK_BEND = { in: 2.4, out: 2.8 };
const trunkC = (s: number) => {
  const a = Math.abs(s);
  const dc =
    a <= TRUNK_BEND.in
      ? REFUEL_CENTER_DC
      : a >= TRUNK_BEND.out
        ? REFUEL_DC
        : REFUEL_CENTER_DC + ((a - TRUNK_BEND.in) / (TRUNK_BEND.out - TRUNK_BEND.in)) * (REFUEL_DC - REFUEL_CENTER_DC);
  return frontSparC(s) + dc;
};
/** Estación de carga: la misma que el original (receptáculo y panel en el borde de ataque derecho). */
const S_RECEPTACLE = RECEPTACLE_S;
const S_FUELING_VALVE: Record<"inner" | "outer", number> = { inner: 7.5, outer: 8.5 };
/** Nodos de la troncal de carga, de izquierda a derecha (s con signo: negativo a la izquierda). */
const TRUNK_NODES: { id: Tp5TankId | "defuel" | "receptacle"; s: number }[] = [
  { id: "outer1", s: -S_FUELING_VALVE.outer },
  { id: "inner1", s: -S_FUELING_VALVE.inner },
  { id: "defuel", s: S_DEFUEL },
  { id: "inner2", s: S_FUELING_VALVE.inner },
  { id: "receptacle", s: S_RECEPTACLE },
  { id: "outer2", s: S_FUELING_VALVE.outer },
];
/** Punto de la troncal en `s` con signo. */
const trunkAt = (s: number): P => onSide(s < 0 ? "left" : "right", L(Math.abs(s), trunkC(s)));
function trunkSegment(s0: number, s1: number): P[] {
  const bends = [SIDE_OF_BODY, TRUNK_BEND.in, TRUNK_BEND.out];
  const inner = [...bends.map((k) => -k).reverse(), ...bends].filter((k) => Math.min(s0, s1) < k && k < Math.max(s0, s1));
  const knots = [s0, ...(s0 < s1 ? inner : inner.reverse()), s1];
  return knots.map(trunkAt);
}
/** Largo del ramal de la troncal a cada válvula de carga; la válvula queda en el medio. */
const FUELING_BRANCH_LEN = 0.45;
const fuelingValveAt = (tank: Tp5TankId): P => {
  const { side, kind } = TP5_TANK_INFO[tank];
  const s = S_FUELING_VALVE[kind];
  return onSide(side, L(s, frontSparC(s) + REFUEL_DC + FUELING_BRANCH_LEN / 2));
};
const fuelingBranch = (tank: Tp5TankId): P[] => {
  const { side, kind } = TP5_TANK_INFO[tank];
  const s = S_FUELING_VALVE[kind];
  return [onSide(side, L(s, frontSparC(s) + REFUEL_DC)), onSide(side, L(s, frontSparC(s) + REFUEL_DC + FUELING_BRANCH_LEN))];
};
const DEFUEL_VALVE = onSide("right", L(S_DEFUEL, frontSparC(S_DEFUEL) + (FEED_DC + REFUEL_DC) / 2));
const DEFUEL_LINE: P[] = [onSide("right", L(S_DEFUEL, frontSparC(S_DEFUEL) + FEED_DC)), trunkAt(S_DEFUEL)];
/** Puerta del panel de carga, junto al receptáculo. */
export const TP5_FUELING_PANEL_AT: P = FUELING_PANEL_AT;

// Venteo (14-16)
// Apenas pasando la costilla 22: el canal desemboca en el surge tank, no lo recorre
const S_SURGE = RIB22 + 0.25;
/** Boca del venteo de ascenso interior: a 3 m, como la del central del original, afuera de la bajada de la troncal. */
const INNER_CLIMB_VENT_S = 3.0;
const VENT_ROUTES: P[][] = [
  // Ascenso: los dos canales pegados al larguero delantero, en paralelo, como en el original
  frontRoute(INNER_CLIMB_VENT_S, S_SURGE, 0.05), // ascenso, interior
  frontRoute(SPLIT + 0.15, S_SURGE, 0.14), // ascenso, exterior: arranca pegado a la costilla estanca
  [L(7.75, rearSparC(7.75) - 0.12), L(S_SURGE, rearSparC(S_SURGE) - 0.12)], // picada, interior
];
const OUTER_DIVE_VENT = L(RIB22, midChordC(RIB22));
const VENT_SCOOP = L(15.0, midChordC(15.0));
/** Disco de alivio (parte del componente 16): en su tapa, hacia adentro de la NACA y a su misma cuerda, como en el original. */
const VENT_RELIEF = L(14.5, midChordC(15.0));

// Medición (17): 10 sondas por tanque interior y 7 por exterior, con las mismas
// estaciones que el informe y el CAD (scripts/esquema_sistema.py, cad_combustible.py)
const PROBE_STATIONS = [
  ...probeStations(10, 0.4, SPLIT - 0.6, 0.42),
  ...probeStations(7, SPLIT + 0.9, RIB22 - 0.9, 0.72),
];
/** Compensadores en el punto bajo de cada tanque (cad_combustible.py). */
const COMPENSATOR_STATIONS = [
  { s: 0.8, chord: 0.55, kind: "interior" },
  { s: SPLIT + 0.5, chord: 0.6, kind: "exterior" },
];

// NGS (19-20): la misma cadena de acondicionamiento y el mismo recorrido del
// NEA que el original (pozo del tren izquierdo, arrestallamas y manguera
// dieléctrica). Al pie de la subida al larguero trasero se bifurca: una rama
// sube al tanque interior 1 y la otra pasa por detrás, por el fondo de los
// pozos del tren, y sube al interior 2. Cada rama entra por su pasamuros y
// descarga por una tobera en la zona trasera de su tanque, lejos del venteo.
/** Fila por la que la rama del interior 2 cruza los pozos del tren, detrás de los reservorios hidráulicos. */
const NEA_BRANCH_Y = 304;
const NEA_UP_X_RIGHT = r2(760 - NEA_UP_X);
const NEA_TEE: P = [NEA_UP_X, NEA_WELL_Y];
const NEA_FITTING_Y = r2(Y(rearSparC((380 - NEA_UP_X) / U)));
const NEA_BRANCHES: { tank: "inner1" | "inner2"; points: P[]; fitting: P; nozzle: P }[] = [
  {
    tank: "inner1",
    points: [NEA_TEE, [NEA_UP_X, NEA_NOZZLE[1] + NEA_NOZZLE_BASE]],
    fitting: [NEA_UP_X, NEA_FITTING_Y],
    nozzle: NEA_NOZZLE,
  },
  {
    tank: "inner2",
    points: [NEA_TEE, [NEA_UP_X, NEA_BRANCH_Y], [NEA_UP_X_RIGHT, NEA_BRANCH_Y], [NEA_UP_X_RIGHT, NEA_NOZZLE[1] + NEA_NOZZLE_BASE]],
    fitting: [NEA_UP_X_RIGHT, NEA_FITTING_Y],
    nozzle: [NEA_UP_X_RIGHT, NEA_NOZZLE[1]],
  },
];

// En el larguero trasero, como en el original (se ve desde el hueco del tren)
const TEMP_SENSOR = L(6.4, rearSparC(6.4) - 0.07);
const TEMP_STEPS = [15, 35, 50, -20, -45];

const LABEL_ANGLE = (Math.atan((0.501 + 0.382) / 2) * 180) / Math.PI;
const TANK_LABEL: Record<Tp5TankId, { at: P }> = {
  inner1: { at: L(6.0, midChordC(6.0, 0.6)) },
  // Al 42 % de la cuerda: deja libre la fila de sondas (72 %)
  outer1: { at: L(11.0, midChordC(11.0, 0.42)) },
  inner2: { at: onSide("right", L(6.0, midChordC(6.0, 0.6))) },
  outer2: { at: onSide("right", L(11.0, midChordC(11.0, 0.42))) },
};
const QUANTITY_STEP_KG: Record<"inner" | "outer", number> = { inner: 500, outer: 250 };

/** Transferencia por gravedad: verde, como los tanques de transferencia del TP. */
export const XFER = "#a3e635";

// ---------------------------------------------------------------------------
// Tanques y estructura

function TankShape({ tank }: { tank: Tp5TankId }) {
  const { state } = useFuelTp5();
  const fraction = state.quantityKg[tank] / TP5_TANK_CAPACITY_KG[tank];
  const color = TP5_TANK_INFO[tank].kind === "inner" ? FUEL : XFER;
  return (
    <polygon
      points={TANK_SHAPES[tank].map((p) => p.join(",")).join(" ")}
      fill={color}
      fillOpacity={0.05 + 0.2 * fraction}
      stroke={color}
      strokeOpacity={0.45}
      strokeWidth="0.3"
      className="pointer-events-none"
    />
  );
}

/** Pared estanca del eje, costilla 5 de la celda colectora, costilla estanca, costillas 22 y 25 y largueros. */
function TankStructure() {
  return (
    <g className="pointer-events-none">
      <line x1={380} y1={Y(frontSparC(0))} x2={380} y2={Y(rearSparC(0))} className="stroke-zinc-300" strokeWidth="0.4" />
      {(["left", "right"] as const).map((side) => {
        const xAt = (s: number) => onSide(side, L(s, 0))[0];
        const rib = (s: number) => ({ x1: xAt(s), y1: Y(frontSparC(s)), x2: xAt(s), y2: Y(rearSparC(s)) });
        return (
          <g key={side}>
            <polygon points={mirrorAll(side, SURGE_SHAPE).map((p) => p.join(",")).join(" ")} className="fill-zinc-500/10 stroke-zinc-500" strokeWidth="0.25" />
            <line {...rib(SPLIT)} className="stroke-zinc-200" strokeWidth="0.45" />
            {[RIB22, RIB25].map((s) => (
              <line key={s} {...rib(s)} className="stroke-zinc-400" strokeWidth="0.32" />
            ))}
            <line {...rib(RIB5)} stroke={FUEL} strokeOpacity="0.7" strokeWidth="0.22" strokeDasharray="0.7 0.45" />
            {[frontSparC, rearSparC].map((spar, i) => (
              <line key={i} x1={xAt(0)} y1={Y(spar(0))} x2={xAt(SIDE_OF_BODY)} y2={Y(spar(SIDE_OF_BODY))} className="stroke-zinc-500" strokeWidth="0.18" />
            ))}
            {[frontSparC, rearSparC].map((spar, i) => (
              <line key={`o${i}`} x1={xAt(SIDE_OF_BODY)} y1={Y(spar(SIDE_OF_BODY))} x2={xAt(RIB25)} y2={Y(spar(RIB25))} className="stroke-zinc-500" strokeWidth="0.18" />
            ))}
            <g transform={`translate(${onSide(side, L(15.2, midChordC(15.2))).join(" ")}) rotate(${side === "left" ? -LABEL_ANGLE : LABEL_ANGLE})`}>
              <TinyLabel x={0} y={1.6} className="fill-zinc-500">
                SURGE
              </TinyLabel>
            </g>
          </g>
        );
      })}
    </g>
  );
}

/** Clapetas (3) de la costilla 5: sólo dejan pasar combustible hacia el eje. */
function CollectorFlappers() {
  return (
    <g>
      {(["left", "right"] as const).map((side) =>
        [0.4, 0.8].map((fraction) => {
          const [x, y] = onSide(side, L(RIB5, midChordC(RIB5, fraction)));
          return (
            <g key={`${side}${fraction}`} transform={`translate(${x} ${y})`}>
              <title>{`Clapeta de la celda colectora · costilla 5 (4,74 m) · tanque interior ${side === "left" ? "1" : "2"}
Sólo deja pasar combustible hacia las bombas: mantiene llena la celda colectora en maniobras (TP5 2.5, componente 3)`}</title>
              <circle r="1.4" fill="transparent" />
              {/* Espejado en el ala derecha: el paso permitido siempre apunta al eje */}
              <g transform={`scale(${side === "left" ? FLAPPER_SCALE : -FLAPPER_SCALE} ${FLAPPER_SCALE})`}>
                <FlapperGlyph />
              </g>
            </g>
          );
        }),
      )}
    </g>
  );
}

function TankLabel({ tank }: { tank: Tp5TankId }) {
  const { state, dispatch } = useFuelTp5();
  const { side, kind, label } = TP5_TANK_INFO[tank];
  const { at } = TANK_LABEL[tank];
  const angle = side === "left" ? -LABEL_ANGLE : LABEL_ANGLE;
  const kg = state.quantityKg[tank];
  const step = QUANTITY_STEP_KG[kind];
  const button = (sign: -1 | 1, x: number) => (
    <g
      transform={`translate(${x} 0)`}
      {...controlProps(`${sign > 0 ? "Agregar" : "Quitar"} ${step} kg en ${label}`, () =>
        dispatch({ type: "setQuantity", tank, kg: kg + sign * step }),
      )}
    >
      <title>{`${sign > 0 ? "Cargar" : "Quitar"} ${step} kg (atajo del simulador, como inyectar una falla)`}</title>
      <circle r="0.95" className="fill-sim-surface stroke-white transition-colors group-hover:stroke-sim-accent" strokeWidth="0.2" />
      <path d={sign > 0 ? "M -0.5 0 H 0.5 M 0 -0.5 V 0.5" : "M -0.5 0 H 0.5"} className="stroke-zinc-200" strokeWidth="0.2" />
    </g>
  );
  return (
    <g transform={`translate(${at[0]} ${at[1]}) rotate(${angle})`}>
      <title>{`${label} (${TP5_TANK_INFO[tank].name}): ${Math.round(kg)} kg de ${TP5_TANK_CAPACITY_KG[tank]} kg utilizables (TP5 2.4)`}</title>
      <text y="-0.35" textAnchor="middle" fontSize="1.15" fontWeight="bold" className="pointer-events-none fill-zinc-300 font-sim-sans tracking-wide">
        {label}
      </text>
      <text y="1.05" textAnchor="middle" fontSize="1.05" className="pointer-events-none fill-zinc-400 font-sim-sans tabular-nums">
        {`${Math.round(kg)} kg`}
      </text>
      {button(-1, -6.2)}
      {button(1, 6.2)}
    </g>
  );
}

// ---------------------------------------------------------------------------
// Alimentación

/**
 * El colector como una línea del extremo exterior izquierdo (bomba 1B, salida
 * al motor 1) al derecho (bomba 2B, motor 2) por el crossfeed, con los puntos
 * donde entra combustible (bombas, retención de succión) o sale (motores, APU,
 * descarga en tierra).
 */
type ManifoldNode = { id: string; side: FeedSide; at: P };
const MANIFOLD_NODES: ManifoldNode[] = (() => {
  const side = (s: FeedSide): ManifoldNode[] => {
    const n = s === "left" ? 1 : 2;
    const nodes: (ManifoldNode | null)[] = [
      { id: `p${n}b`, side: s, at: onSide(s, L(S_PUMP.b, C_MANIFOLD)) },
      { id: `bypass${n}`, side: s, at: onSide(s, L(S_BYPASS, C_MANIFOLD)) },
      s === "left" ? { id: "apu", side: s, at: L(S_APU_TEE, C_MANIFOLD) } : null,
      { id: `p${n}a`, side: s, at: onSide(s, L(S_PUMP.a, C_MANIFOLD)) },
    ];
    return nodes.filter((node): node is ManifoldNode => node !== null);
  };
  return [...side("left"), { id: "crossfeed", side: "left", at: CROSSFEED_VALVE }, ...side("right").reverse()];
})();
const MANIFOLD_INDEX = new Map(MANIFOLD_NODES.map((node, i) => [node.id, i]));
/** Salida del colector hacia el motor de cada lado. */
const ENGINE_NODE: Record<FeedSide, string> = { left: "p1b", right: "p2b" };

/** Caudal neto en cada tramo del colector (positivo hacia la derecha). */
function manifoldSegmentFlows(state: FuelSystemTp5State, indications: FuelTp5Indications): number[] {
  const flows = MANIFOLD_NODES.slice(1).map(() => 0);
  const route = (sources: string[], consumer: string) => {
    const to = MANIFOLD_INDEX.get(consumer)!;
    for (const source of sources) {
      const from = MANIFOLD_INDEX.get(source)!;
      const sign = to > from ? 1 : -1;
      for (let i = Math.min(from, to); i < Math.max(from, to); i++) flows[i] += sign / sources.length;
    }
  };
  for (const engine of ["eng1", "eng2"] as const) {
    if (!state.running[engine]) continue;
    const side = ENGINE_SIDE[engine];
    const { feed } = indications.engines[engine];
    if (feed.kind === "pressure") route(feed.pumps, ENGINE_NODE[side]);
    else if (feed.kind === "suction") route([side === "left" ? "bypass1" : "bypass2"], ENGINE_NODE[side]);
  }
  if (state.running.apu) {
    const { feed } = indications.apu;
    if (feed.kind === "pressure") route(feed.pumps, "apu");
    else if (feed.kind === "suction") route(["bypass1"], "apu");
  }
  const { defuelFeed, valveOpen, defuelingToTruck } = indications.fueling;
  if (defuelFeed.kind === "pressure" && (defuelingToTruck || Object.values(valveOpen).some(Boolean))) {
    route(defuelFeed.pumps, ENGINE_NODE.right);
  }
  return flows;
}

function useFeedState() {
  const { state, indications } = useFuelTp5();
  const defueling =
    indications.fueling.defuelFeed.kind === "pressure" &&
    (indications.fueling.defuelingToTruck || Object.values(indications.fueling.valveOpen).some(Boolean));
  const sideKind = (side: FeedSide): FeedKind => {
    const engine: EngineId = side === "left" ? "eng1" : "eng2";
    if (indications.engines[engine].feed.kind === "pressure") return "pressure";
    if (side === "left" && indications.apu.feed.kind === "pressure") return "pressure";
    const suction =
      (state.running[engine] && indications.engines[engine].feed.kind === "suction") ||
      (side === "left" && state.running.apu && indications.apu.feed.kind === "suction");
    return suction ? "suction" : "none";
  };
  const delivering = new Set<Tp5PumpId>([
    ...(["eng1", "eng2"] as const).flatMap((engine) => (state.running[engine] ? indications.engines[engine].feed.pumps : [])),
    ...(state.running.apu ? indications.apu.feed.pumps : []),
    ...(defueling ? indications.fueling.defuelFeed.pumps : []),
  ]);
  return { state, indications, sideKind, delivering, defueling };
}

function Manifold() {
  const { state, indications, sideKind, delivering } = useFeedState();
  const flows = manifoldSegmentFlows(state, indications);
  return (
    <g data-fuel-zone="manifold">
      {flows.map((flow, i) => {
        const a = MANIFOLD_NODES[i];
        const b = MANIFOLD_NODES[i + 1];
        const side = b.id === "crossfeed" ? a.side : b.side;
        const kind = sideKind(side);
        return (
          <FuelLine
            key={`${a.id}-${b.id}`}
            points={flow < 0 ? [b.at, a.at] : [a.at, b.at]}
            state={kind}
            flowing={Math.abs(flow) > 1e-9}
            tier="major"
            title={`Colector de bombas ${side === "left" ? "izquierdo (motor 1)" : "derecho (motor 2)"}, 3 in · ${FEED_TEXT[kind]}`}
          />
        );
      })}
      {(["left", "right"] as const).map((side) => {
        const engine: EngineId = side === "left" ? "eng1" : "eng2";
        const n = side === "left" ? 1 : 2;
        const bypassFlow =
          (state.running[engine] && indications.engines[engine].feed.kind === "suction") ||
          (side === "left" && state.running.apu && indications.apu.feed.kind === "suction");
        const [mx, my] = onSide(side, BYPASS_MOUTH);
        const [cx, cy] = onSide(side, BYPASS_CHECK);
        return (
          <g key={side}>
            {([`p${n}a`, `p${n}b`] as Tp5PumpId[]).map((pump) => {
              const at = PUMP_AT[pump];
              return (
                <g key={pump}>
                  <FuelLine
                    points={[at, [at[0], Y(C_MANIFOLD)]]}
                    state={indications.pumps[pump].operating ? "pressure" : "none"}
                    flowing={delivering.has(pump)}
                    title={`Descarga de la bomba ${TP5_PUMPS[pump].label} (retención de descarga integrada en la carcasa)`}
                  />
                </g>
              );
            })}
            {/* Retención de succión (2): boca abierta en la celda colectora, en paralelo con las bombas */}
            <FuelLine
              points={[[mx, my], onSide(side, L(S_BYPASS, C_MANIFOLD))]}
              state={bypassFlow ? "suction" : "none"}
              flowing={bypassFlow}
              dash="0.9 0.6"
              tier="minor"
              title={`Retención de succión · tanque interior ${n}: el motor aspira de la celda colectora si fallan las dos bombas (TP5 2.5, componente 2)`}
            />
            <path d={`M ${mx} ${my - 0.9} V ${my + 0.9}`} stroke={bypassFlow ? FUEL : IDLE} strokeWidth="0.3" className="pointer-events-none" transform={`rotate(90 ${mx} ${my})`} />
            <g>
              <title>{`Retención de succión (bypass) · tanque interior ${n} · 2 in, de asiento
Sólo deja pasar hacia el colector: con presión de bombas queda cerrada
Techo de succión: ${indications.suctionAvailable ? "la altitud actual permite succión" : "SUPERADO, la succión no alcanza (TP5 2.6)"}`}</title>
              <CheckValveGlyph x={cx} y={cy} angle={90} />
            </g>
          </g>
        );
      })}
    </g>
  );
}

function Tp5PumpControl({ pump }: { pump: Tp5PumpId }) {
  const { state, indications, dispatch } = useFuelTp5();
  const [x, y] = PUMP_AT[pump];
  const failed = state.pumpFailed[pump];
  const { operating, lowPressureLit } = indications.pumps[pump];
  const glyph = failed ? "failed" : operating ? "operating" : lowPressureLit ? "low" : "off";
  const status = failed
    ? "FALLADA"
    : operating
      ? "FUNCIONANDO"
      : !state.pumpSwitches[pump]
        ? "switch en OFF"
        : "SIN COMBUSTIBLE EN LA ENTRADA (baja presión)";
  const { label, side } = TP5_PUMPS[pump];
  return (
    <g
      transform={`translate(${x} ${y})`}
      data-sensor-id={`fuel-tp5-pump-${pump}`}
      {...controlProps(`Bomba ${label}: ${status}`, () => dispatch({ type: "setPumpFailed", pump, failed: !failed }))}
    >
      <title>{`Bomba de alimentación ${label} · celda colectora del tanque interior ${side === "left" ? "1" : "2"}, larguero trasero
Parker 9C222-1 (centrífuga sumergida, 230 V CA): sola alimenta los dos motores, 13 190 kg/h (TP5 2.7)
Estado: ${status}${lowPressureLit ? " · luz LOW PRESSURE encendida" : ""}
(Clic para ${failed ? "reparar" : "simular la falla de la bomba"})`}</title>
      <circle r="1.8" fill="transparent" />
      <circle r="1.65" fill="none" stroke="#ffffff" strokeWidth="0.22" strokeDasharray="0.6 0.45" className="opacity-0 transition-opacity group-hover:opacity-80" />
      <PumpGlyph state={glyph} angle={-90} />
    </g>
  );
}

function Ejectors() {
  const { indications } = useFuelTp5();
  return (
    <g>
      {(["left", "right"] as const).map((side) => {
        const n = side === "left" ? 1 : 2;
        // El caudal motriz sale de la bomba A: sin ella el eyector se detiene
        const active = indications.pumps[`p${n}a` as Tp5PumpId].operating;
        const [x, y] = onSide(side, EJECTOR);
        return (
          <g key={side}>
            {/* Caudal motriz: sale de la descarga de la bomba A */}
            <FuelLine
              points={mirrorAll(side, EJECTOR_MOTIVE)}
              state={active ? "pressure" : "none"}
              flowing={active}
              tier="fine"
              title={`Caudal motriz del eyector ${n}: derivación de la descarga de la bomba ${n}A a la tobera`}
            />
            <FuelLine
              points={mirrorAll(side, EJECTOR_SUCTION)}
              state={active ? "suction" : "none"}
              flowing={active}
              tier="fine"
              title={`Succión del eyector ${n}: toma de agua en el punto bajo de la celda colectora`}
            />
            <TankPort at={onSide(side, EJECTOR_SUCTION_PORT)} color={active ? FUEL : IDLE} />
            <FuelLine
              points={mirrorAll(side, EJECTOR_OUTLET)}
              state={active ? "suction" : "none"}
              flowing={active}
              tier="fine"
              title={`Descarga del eyector ${n}: agua y combustible hacia la entrada de la bomba ${n}A`}
            />
            <TankPort at={onSide(side, EJECTOR_OUTLET_PORT)} color={active ? FUEL : IDLE} />
            {/* Tobera del lado del eje (entrada motriz), difusor hacia afuera */}
            <g transform={`translate(${x} ${y}) rotate(${side === "left" ? 180 : 0})`}>
              <title>{`Eyector de agua · celda colectora del tanque interior ${n} (TP5 2.5, componente 4)
Movido por una parte del caudal de la bomba ${n}A: extrae el agua del punto bajo y la mezcla con el combustible al motor
Estado: ${active ? "FUNCIONANDO" : `detenido (sin la bomba ${n}A)`}`}</title>
              <circle r="1.7" fill="transparent" />
              <JetPumpGlyph active={active} />
            </g>
          </g>
        );
      })}
    </g>
  );
}

function Tp5MotorValve({ valve, at, angle, name, note }: { valve: Tp5MotorValveId; at: P; angle: number; name: string; note: string }) {
  const { state, dispatch } = useFuelTp5();
  const open = state.valveOpen[valve];
  const stuck = state.valveStuck[valve];
  return (
    <g
      data-sensor-id={`fuel-tp5-valve-${valve}`}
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

function EngineSupply({ engine }: { engine: EngineId }) {
  const { state, indications, dispatch } = useFuelTp5();
  const { defueling } = useFeedState();
  const side = ENGINE_SIDE[engine];
  const n = engine === "eng1" ? 1 : 2;
  const s = (p: P) => onSide(side, p);
  const lights = indications.engines[engine];
  const sparOpen = state.valveOpen[engine === "eng1" ? "spar1" : "spar2"];
  const running = state.running[engine];
  // La succión sólo existe mientras el motor aspira; la presión de bombas está igual
  const lineKind: FeedKind = lights.feed.kind === "suction" && !running ? "none" : lights.feed.kind;
  const supply: FeedKind = sparOpen ? lineKind : "none";
  const clogged = state.filterClogged[engine];
  const defuelSide = side === "right" && defueling;
  return (
    <g data-fuel-zone={engine}>
      <FuelLine
        points={mirrorAll(side, FEED_TO_TEE)}
        state={defuelSide ? "pressure" : lineKind}
        flowing={running || defuelSide}
        tier="major"
        title={`Línea de alimentación del motor ${n}, 2 in: del colector por detrás del larguero delantero`}
      />
      <FuelLine
        points={mirrorAll(side, TEE_TO_SPAR)}
        state={lineKind}
        flowing={running}
        tier="major"
        title={`Línea de alimentación del motor ${n} hasta la válvula de corte`}
      />
      <FuelLine
        points={[...STRUT_LINE.map(s), s(ENGINE_PUMP_INLET)]}
        state={supply}
        flowing={running}
        tier="major"
        title={`Pilón del motor ${n}: tubo de acero inoxidable y manguera de PTFE hasta la bomba del motor (TP5 2.5)`}
      />
      <EngineFuelCircuit
        engine={engine}
        supply={supply}
        running={running}
        engineValveOpen={lights.engineValveOpen}
        engineValveTitle={`Válvula de combustible del motor ${n} (en la HMU, parte del motor)
Estado: ${lights.engineValveOpen ? "ABIERTA" : "CERRADA"}`}
        clogged={clogged}
        onToggleFilter={() => dispatch({ type: "setFilterClogged", engine, clogged: !clogged })}
        filterSensorId={`fuel-tp5-filter-${engine}`}
        filterNote=" (con bypass e indicación de obstrucción, provisto con el motor; TP5 2.5, componente 6)"
      />
      <Tp5MotorValve
        valve={engine === "eng1" ? "spar1" : "spar2"}
        at={tp5SparValveAt(engine)}
        angle={-90}
        name={`Válvula de corte del motor ${n}`}
        note="guillotina de 2 in, 28 V CC, en el larguero delantero afuera del pilón; la cierran la start lever y la manija de fuego (TP5 2.5, componente 5)"
      />
    </g>
  );
}

function CrossfeedValve() {
  return (
    <Tp5MotorValve
      valve="crossfeed"
      at={CROSSFEED_VALVE}
      angle={0}
      name="Válvula de crossfeed"
      note="guillotina de 2 in, 28 V CC, a la derecha de la pared del eje: une los dos colectores (TP5 2.5, componente 7)"
    />
  );
}

function ApuSupply() {
  const { state, indications } = useFuelTp5();
  const feed = indications.apu.feed;
  const running = state.running.apu;
  const sovOpen = state.valveOpen.apu;
  return (
    <g data-fuel-zone="apu">
      <FuelLine
        points={APU_TAP}
        state={feed.kind === "pressure" ? "pressure" : running ? feed.kind : "none"}
        flowing={running}
        tier="minor"
        title="Línea del APU, 3/8 in, desde el colector izquierdo"
      />
      <FuelLine
        points={TP5_APU_FUEL_LINE}
        state={running && sovOpen ? feed.kind : "none"}
        flowing={running}
        tier="minor"
        title="Línea del APU con camisa drenada por el fuselaje hasta el cono de cola (TP5 2.5)"
      />
      <SystemTerminal
        at={TP5_APU_FUEL_LINE[TP5_APU_FUEL_LINE.length - 1]}
        direction="down"
        label="APU"
        title="APU (cono de cola): toma combustible del colector izquierdo o, sin bombas, por succión del interior 1"
        active={running}
        offsetX={0.9}
        size="small"
      />
      <Tp5MotorValve
        valve="apu"
        at={TP5_APU_FUEL_SHUTOFF_VALVE_AT}
        angle={0}
        name="Válvula de corte del APU"
        note="guillotina de 3/8 in, 28 V CC, a la salida del colector izquierdo (TP5 2.5, componente 8)"
      />
      <TinyLabel x={TP5_APU_FUEL_SHUTOFF_VALVE_AT[0]} y={TP5_APU_FUEL_SHUTOFF_VALVE_AT[1] + 2} className="fill-zinc-300">
        APU
      </TinyLabel>
    </g>
  );
}

// ---------------------------------------------------------------------------
// Transferencia

function Transfer() {
  const { state, indications, dispatch } = useFuelTp5();
  return (
    <g data-fuel-zone="transfer">
      {(Object.keys(TRANSFER_AT) as Tp5TransferValveId[]).map((valve) => {
        const [x, y] = TRANSFER_AT[valve];
        const { side, label } = TP5_TRANSFER[valve];
        const flowing = state.valveOpen[valve] && indications.transfer[side].active;
        const outboard = side === "left" ? -1 : 1;
        return (
          <g key={valve}>
            <FuelLine
              points={[[x + outboard * XFER_STUB, y], [x - outboard * XFER_STUB, y]]}
              color={XFER}
              state={flowing ? "active" : "none"}
              flowing={flowing}
              tier="minor"
              title={`Paso por gravedad del exterior al interior por la válvula ${label}`}
            />
            <Tp5MotorValve
              valve={valve}
              at={[x, y]}
              angle={0}
              name={`Válvula de transferencia ${label}`}
              note={`guillotina de 2,5 in, 28 V CC, en la costilla estanca (8,0 m); normalmente cerrada; la abren los detectores o el switch XFER (TP5 2.5, componente 9)`}
            />
          </g>
        );
      })}
      {(Object.keys(DETECTOR_AT) as Tp5DetectorId[]).map((detector) => {
        const [x, y] = DETECTOR_AT[detector];
        const failed = state.detectorFailed[detector];
        const tripped = indications.detectors[detector];
        const { side, label } = TP5_DETECTOR[detector];
        return (
          <g
            key={detector}
            transform={`translate(${x} ${y})`}
            data-sensor-id={`fuel-tp5-detector-${detector}`}
            {...controlProps(`Detector de nivel ${label}: ${failed ? "fallado" : tripped ? "nivel bajo" : "normal"}`, () =>
              dispatch({ type: "setDetectorFailed", detector, failed: !failed }),
            )}
          >
            <title>{`Detector de nivel ${label} · tanque interior ${side === "left" ? "1" : "2"}, junto a la costilla estanca (TP5 2.5, componente 10)
Ordena abrir las dos válvulas de transferencia de su lado cuando el interior baja a ${XFER_START_KG} kg; quedan abiertas hasta la próxima carga
Estado: ${failed ? "FALLADO (no detecta)" : tripped ? "NIVEL BAJO DETECTADO" : "nivel normal"}
(Clic para ${failed ? "repararlo" : "simular la falla del detector"})`}</title>
            <rect x="-1.2" y="-1.2" width="2.4" height="2.4" fill="transparent" />
            <rect
              x="-0.6"
              y="-0.6"
              width="1.2"
              height="1.2"
              className="fill-sim-surface"
              stroke={failed ? FAILED : "#ffffff"}
              strokeWidth="0.22"
              strokeDasharray={failed ? "0.4 0.3" : undefined}
            />
            {/* Contorno blanco; el color de la transferencia adentro cuando detecta nivel bajo */}
            {!failed && <rect x="-0.32" y="-0.32" width="0.64" height="0.64" fill={tripped ? XFER : "#3f3f46"} />}
            {failed && <path d="M -0.6 -0.6 L 0.6 0.6 M -0.6 0.6 L 0.6 -0.6" stroke={FAILED} strokeWidth="0.18" />}
          </g>
        );
      })}
    </g>
  );
}

// ---------------------------------------------------------------------------
// Carga y descarga

/** Caudal neto en cada tramo de la troncal de carga (positivo hacia la derecha). */
function trunkSegmentFlows(state: FuelSystemTp5State, indications: FuelTp5Indications): number[] {
  const flows = TRUNK_NODES.slice(1).map(() => 0);
  const index = new Map(TRUNK_NODES.map((node, i) => [node.id, i]));
  const route = (from: string, to: string) => {
    const a = index.get(from as Tp5TankId)!;
    const b = index.get(to as Tp5TankId)!;
    const sign = b > a ? 1 : -1;
    for (let i = Math.min(a, b); i < Math.max(a, b); i++) flows[i] += sign;
  };
  const { valveOpen, defuelingToTruck } = indications.fueling;
  const source = state.fuelTruckConnected ? "receptacle" : "defuel";
  for (const tank of Object.keys(valveOpen) as Tp5TankId[]) {
    if (valveOpen[tank]) route(source, tank);
  }
  if (defuelingToTruck) route("defuel", "receptacle");
  return flows;
}

function FuelingStation({ onOpenPanel }: { onOpenPanel: () => void }) {
  const { state, indications, dispatch } = useFuelTp5();
  const { fueling } = indications;
  const truck = state.fuelTruckConnected;
  const flows = trunkSegmentFlows(state, indications);
  const anyFlow = flows.some((flow) => flow !== 0);
  const defuelOpen = state.manualDefuelValveOpen;
  const defuelFlow = fueling.defuelFeed.kind === "pressure" && (fueling.defuelingToTruck || (!truck && anyFlow));
  const receptacleFlow = truck && anyFlow;
  // La línea de descarga tiene combustible con la válvula abierta y presión en un extremo: camión o bombas
  const defuelLineLive = defuelOpen && (truck || fueling.defuelFeed.kind === "pressure");
  return (
    <g data-fuel-zone="fueling">
      {flows.map((flow, i) => {
        const a = TRUNK_NODES[i].s;
        const b = TRUNK_NODES[i + 1].s;
        return (
          <FuelLine
            key={i}
            points={trunkSegment(flow < 0 ? b : a, flow < 0 ? a : b)}
            color={REFUEL}
            state={anyFlow || truck ? "active" : "none"}
            flowing={flow !== 0}
            tier="minor"
            title="Troncal de carga, 2,5 in, pegada al larguero delantero (TP5 2.5)"
          />
        );
      })}
      <FuelLine
        points={fueling.defuelingToTruck ? [trunkAt(S_RECEPTACLE), RECEPTACLE] : [RECEPTACLE, trunkAt(S_RECEPTACLE)]}
        color={REFUEL}
        state={truck ? "active" : "none"}
        flowing={receptacleFlow}
        tier="minor"
      />
      {(Object.keys(fueling.valveOpen) as Tp5TankId[]).map((tank) => {
        const open = fueling.valveOpen[tank];
        const [x, y] = fuelingValveAt(tank);
        return (
          <g key={tank}>
            <FuelLine points={fuelingBranch(tank)} color={REFUEL} state={open ? "active" : "none"} flowing={open} tier="minor" />
            <g transform={`translate(${x} ${y}) rotate(90)`}>
              <title>{`Válvula de carga · ${TP5_TANK_INFO[tank].name} (asiento piloteado, 2,5 in, solenoide; TP5 2.5, componente 12)
Estado: ${open ? "ABIERTA · cargando" : "CERRADA"}${state.fuelingValveSwitches[tank] ? " · switch OPEN" : ""}
Un interruptor de nivel alto la cierra con el tanque lleno`}</title>
              <SolenoidValveGlyph open={open} />
            </g>
          </g>
        );
      })}

      {/* Válvula de descarga en tierra (13): alimentación derecha ↔ troncal de carga */}
      <FuelLine
        points={DEFUEL_LINE}
        color={REFUEL}
        state={defuelLineLive ? "active" : "none"}
        flowing={defuelFlow}
        tier="minor"
        dash="1 0.5"
        title="Línea de descarga en tierra (alimentación derecha ↔ troncal de carga)"
      />
      <g
        data-sensor-id="fuel-tp5-defuel-valve"
        {...controlProps(`Válvula de descarga en tierra: ${defuelOpen ? "abierta" : "cerrada"}`, () =>
          dispatch({ type: "setManualDefuelValve", open: !defuelOpen }),
        )}
      >
        <circle cx={DEFUEL_VALVE[0]} cy={DEFUEL_VALVE[1]} r="1.7" fill="transparent" />
        <ShutoffValve
          x={DEFUEL_VALVE[0]}
          y={DEFUEL_VALVE[1]}
          angle={90}
          open={defuelOpen}
          title={`Válvula de descarga en tierra · guillotina manual de 2 in (TP5 2.5, componente 13)
Une la alimentación derecha con la línea de carga: con las bombas encendidas se descarga cualquier tanque por el receptáculo
(con el camión conectado: descarga al camión; sin camión: transferencia en tierra a otro tanque)
Estado: ${defuelOpen ? "ABIERTA" : "CERRADA"} (clic para ${defuelOpen ? "cerrarla" : "abrirla"})`}
        />
      </g>

      <g>
        <title>{`Receptáculo de carga a presión por un solo punto, intradós del ala derecha (TP5 2.5, componente 11) · ${
          truck ? "manguera del camión CONECTADA" : "sin manguera (conectala con FUEL TRUCK)"
        }`}</title>
        <circle cx={RECEPTACLE[0]} cy={RECEPTACLE[1]} r="0.75" className="fill-sim-surface stroke-white" strokeWidth="0.2" />
        <circle cx={RECEPTACLE[0]} cy={RECEPTACLE[1]} r="0.4" fill={truck ? REFUEL : "#a1a1aa"} />
      </g>
      <g
        transform={`translate(${TP5_FUELING_PANEL_AT[0]} ${TP5_FUELING_PANEL_AT[1]})`}
        data-sensor-id="fuel-tp5-fueling-panel"
        {...controlProps("Abrir el panel de carga", onOpenPanel)}
      >
        <title>{`Panel de carga · junto al receptáculo
Al abrir la puerta se energiza el panel
(Clic para abrir el panel)`}</title>
        <g transform={`rotate(${FUELING_PANEL_ANGLE})`}>
          <rect x="-2.6" y="-1.6" width="5.2" height="3.2" fill="transparent" />
          <rect x="-2.3" y="-1.2" width="4.6" height="2.4" rx="0.3" className="fill-sim-surface stroke-white transition-colors group-hover:stroke-sim-accent" strokeWidth="0.3" />
          {(["outer2", "inner2", "inner1", "outer1"] as const).map((tank, i) => (
            <circle key={tank} cx={-1.5 + i * 1} cy="0" r="0.3" fill={fueling.valveLightLit[tank] ? "#3b6bff" : "#3f3f46"} />
          ))}
        </g>
        <TinyLabel x={-0.6} y={3.3} className="fill-zinc-300">
          CARGA
        </TinyLabel>
      </g>
    </g>
  );
}

// ---------------------------------------------------------------------------
// Venteo, temperatura e inertización

function Vents() {
  return (
    <g data-fuel-zone="vents" className="pointer-events-none">
      {(["left", "right"] as const).map((side) => (
        <g key={side}>
          {VENT_ROUTES.map((route, i) => (
            <g key={i}>
              <FuelLine points={mirrorAll(side, route)} color={VENT} state="active" tier="fine" dash="0.5 0.45" />
              <TankPort at={onSide(side, route[0])} color={VENT} />
              <TankPort at={onSide(side, route[route.length - 1])} color={VENT} />
            </g>
          ))}
          <TankPort at={onSide(side, OUTER_DIVE_VENT)} color={VENT} />
          <g transform={`translate(${onSide(side, VENT_SCOOP).join(" ")})`}>
            <VentScoopGlyph />
          </g>
        </g>
      ))}
    </g>
  );
}

function VentTitles() {
  return (
    <g>
      {(["left", "right"] as const).map((side) => (
        <g key={side}>
          <VentReliefValve
            at={onSide(side, VENT_RELIEF)}
            side={side}
            title={`Disco de alivio del tanque de alivio ${side === "left" ? "izquierdo" : "derecho"} (TP5 2.5, componente 16): en su tapa del intradós, hacia adentro de la toma NACA
Protege el tanque si se tapa el arrestallamas del venteo (por ejemplo, con hielo); una vez que revienta hay que reemplazarlo en tierra`}
          />
          <circle cx={onSide(side, VENT_SCOOP)[0]} cy={onSide(side, VENT_SCOOP)[1]} r="1.2" fill="transparent">
            <title>{`Toma NACA del tanque de alivio ${side === "left" ? "izquierdo" : "derecho"} (TP5 2.5, componente 16)
Ventea a la atmósfera y da presión positiva en vuelo; arrestallamas y disco de alivio
Cada tanque tiene dos entradas abiertas (14): la de ascenso en la esquina interior delantera y la de picada en la exterior trasera`}</title>
          </circle>
        </g>
      ))}
    </g>
  );
}

/** Sondas capacitivas (17) y compensadores: equipo fijo, con su tooltip. */
function GaugingProbes() {
  return (
    <g>
      {(["left", "right"] as const).map((side) => (
        <g key={side}>
          {PROBE_STATIONS.map(({ s, chord }) => {
            const [x, y] = onSide(side, L(s, midChordC(s, chord)));
            return (
              <g key={s} transform={`translate(${x} ${y})`}>
                <title>{`Sonda capacitiva de cantidad · ${s < SPLIT ? "tanque interior" : "tanque exterior"} ${side === "left" ? "1" : "2"} · ${s.toFixed(1).replace(".", ",")} m del eje
10 por tanque interior y 7 por exterior, repartidas a lo largo del tanque para medir en cualquier actitud (TP5 2.5, componente 17)`}</title>
                <circle r="0.9" fill="transparent" />
                <ProbeGlyph />
              </g>
            );
          })}
          {COMPENSATOR_STATIONS.map(({ s, chord, kind }) => {
            const [x, y] = onSide(side, L(s, midChordC(s, chord)));
            return (
              <g key={kind} transform={`translate(${x} ${y})`}>
                <title>{`Compensador · tanque ${kind} ${side === "left" ? "1" : "2"}: en el punto bajo, corrige la medición por la densidad (TP5 2.5, componente 17)`}</title>
                <circle r="0.9" fill="transparent" />
                <ProbeGlyph compensator />
              </g>
            );
          })}
        </g>
      ))}
    </g>
  );
}

function TempSensor() {
  const { state, dispatch } = useFuelTp5();
  const t = state.fuelTempC;
  const next = TEMP_STEPS[(TEMP_STEPS.indexOf(t) + 1) % TEMP_STEPS.length] ?? TEMP_STEPS[0];
  const outOfLimits = t > 49 || t < -40;
  return (
    <g
      transform={`translate(${TEMP_SENSOR[0]} ${TEMP_SENSOR[1]})`}
      data-sensor-id="fuel-tp5-temp-sensor"
      {...controlProps(`Sensor de temperatura de combustible: ${t} °C`, () => dispatch({ type: "setFuelTemp", celsius: next }))}
    >
      <title>{`Sensor de temperatura de combustible · tanque interior 1 (TP5 2.5, componente 17)
Temperatura: ${t} °C${outOfLimits ? " · FUERA DE LÍMITES (con Jet A-1 la bomba elegida limita el combustible a −40 °C, TP5 2.7)" : ""}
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

function NgsModule() {
  const { state, indications, dispatch } = useFuelTp5();
  const next = NGS_CYCLE[(NGS_CYCLE.indexOf(state.ngsStatus) + 1) % NGS_CYCLE.length];
  const operating = indications.ngs.operating && state.ngsStatus !== "inoperative";
  return (
    <g data-fuel-zone="ngs-distribution">
      <FuelLine
        points={NEA_WELL_ROUTE}
        color={NEA}
        state={operating ? "active" : "none"}
        flowing={operating}
        tier="fine"
        dash="0.8 0.5"
        title="NEA: de la cadena del NGS al pozo del tren izquierdo, donde se bifurca hacia los dos tanques interiores"
      />
      {NEA_BRANCHES.map(({ tank, points }) => (
        <FuelLine
          key={tank}
          points={points}
          color={NEA}
          state={operating ? "active" : "none"}
          flowing={operating}
          tier="fine"
          dash="0.8 0.5"
          title={`NEA: rama al tanque ${tank === "inner1" ? "interior 1" : "interior 2"}, por el larguero trasero`}
        />
      ))}
      <NeaWellEquipment />
      {NEA_BRANCHES.map(({ tank, fitting, nozzle }) => (
        <g key={tank}>
          <NeaSparFitting at={fitting} />
          <NeaNozzle
            at={nozzle}
            operating={operating}
            title={`Tobera de descarga del NEA en el tanque ${tank === "inner1" ? "interior 1" : "interior 2"}: en su zona trasera, lejos de la entrada del venteo`}
          />
        </g>
      ))}
      <NgsChain
        operating={operating}
        highFlow={state.flightPhase === "DESCENT"}
        status={state.ngsStatus}
        onCycle={() => dispatch({ type: "setNgsStatus", status: next })}
        sensorId="fuel-tp5-ngs"
        note={`TP5 2.5, componentes 19 y 20: entrega NEA (< 12 % de O2) a los dos tanques interiores, una tobera en cada uno
${operating ? "INERTIZANDO (en vuelo)" : "En tierra está apagado"}`}
      />
    </g>
  );
}

// ---------------------------------------------------------------------------
// Capas

export function FuelTp5UnderLayer({ bleedShown }: { bleedShown: boolean }) {
  return (
    <g data-layer="fuel-tp5-under" className="select-none">
      {bleedShown && <NgsBleedInlet />}
      {(["outer1", "inner1", "inner2", "outer2"] as const).map((tank) => (
        <TankShape key={tank} tank={tank} />
      ))}
      <TankStructure />
      <Vents />
    </g>
  );
}

export function FuelTp5Layer({ onOpenFuelingPanel }: { onOpenFuelingPanel: () => void }) {
  return (
    <g data-layer="fuel-tp5" className="select-none" aria-label="Sistema de combustible del TP5">
      <AccessDoors />
      <FuelCasingLayer>
        <CollectorFlappers />
        <GaugingProbes />
        <VentTitles />
        <FuelingStation onOpenPanel={onOpenFuelingPanel} />
        <NgsModule />
        <Manifold />
        <ApuSupply />
        <EngineSupply engine="eng1" />
        <EngineSupply engine="eng2" />
        <CrossfeedValve />
        <Ejectors />
        <Transfer />
        {(Object.keys(PUMP_AT) as Tp5PumpId[]).map((pump) => (
          <Tp5PumpControl key={pump} pump={pump} />
        ))}
        <TempSensor />
        {/* Misma estructura que el original: los intercambiadores quedan en los tanques interiores */}
        <HydraulicHeatExchanger side="left" tankName="tanque interior 1" />
        <HydraulicHeatExchanger side="right" tankName="tanque interior 2" />
        <AirframeFuelEquipment apuLineX={TP5_APU_FUEL_LINE[2][0]} />
        {(["outer1", "inner1", "inner2", "outer2"] as const).map((tank) => (
          <TankLabel key={tank} tank={tank} />
        ))}
      </FuelCasingLayer>
    </g>
  );
}

// ---------------------------------------------------------------------------
// Popover del panel de carga

export function Tp5FuelingPanelPopover({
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
      anchor={TP5_FUELING_PANEL_AT}
      anchorHalfWidth={2.6}
      title="FUELING PANEL · TP5"
      location="R WING, NEXT TO THE RECEPTACLE"
      ariaLabel="Panel de carga del TP5"
      closeLabel="Cerrar el panel de carga"
      size={TP5_FUELING_PANEL_SIZE}
      onClose={onClose}
    >
      <FuelingDoor />
      <Tp5FuelingPanel />
    </PlanViewPopover>
  );
}

/**
 * Abrir el popover abre la puerta del panel, que lo energiza. Al cerrarlo la
 * puerta queda abierta mientras haya una válvula de carga en OPEN (la carga
 * sigue y se ven las líneas); con todas en CLOSED se cierra.
 */
function FuelingDoor() {
  const { dispatch } = useFuelTp5();
  useEffect(() => {
    dispatch({ type: "setFuelingDoor", open: true });
    return () => dispatch({ type: "leaveFuelingPanel" });
  }, [dispatch]);
  return null;
}
