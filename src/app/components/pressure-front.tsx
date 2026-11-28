"use client";

// Frente de presión: dinámica sólo visual para la red neumática. Cuando un
// link se presuriza, su color avanza desde el extremo aguas arriba (llenado);
// cuando se despresuriza, el color se retira hacia aguas abajo (vaciado). Los
// retardos salen de la distancia que recorre el aire desde la fuente, así el
// frente avanza a velocidad constante por toda la red. La simulación no
// espera a la animación.

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { computeLinkOrder, type LinkOrder } from "../simulation/pneumatic/link-flow";
import type {
  Point,
  PneumaticLayout,
  PneumaticNetwork,
  PneumaticRuntimeState,
  PneumaticSolution,
} from "../simulation/pneumatic/types";
import { useSimSettings, type FillSpeed } from "../simulation/sim-settings-store";

/** Velocidad del frente al llenar y al vaciar, en unidades del plano por segundo. */
export const FRONT_SPEED: Record<Exclude<FillSpeed, "off">, { fill: number; drain: number }> = {
  slow: { fill: 45, drain: 70 },
  fast: { fill: 120, drain: 180 },
};

export interface FrontTransition {
  kind: "fill" | "drain";
  /** Recorrido orientado aguas arriba → aguas abajo. */
  d: string;
  length: number;
  /** Instante de inicio (performance.now) y duración, en ms. */
  startAt: number;
  duration: number;
  /** Color con el que se vacía (el que tenía antes de despresurizarse). */
  color?: string;
  version: number;
}

const routeLength = (route: Point[]) =>
  route.slice(1).reduce((sum, point, i) => sum + Math.hypot(point.x - route[i].x, point.y - route[i].y), 0);

const toD = (route: Point[]) => route.map(({ x, y }, i) => `${i ? "L" : "M"}${x} ${y}`).join(" ");

/**
 * Transiciones de llenado y vaciado en curso, por link. `onDone` se llama al
 * terminar cada animación para que el link vuelva a dibujarse normal.
 */
export function usePressureFront({
  network,
  layout,
  solution,
  runtimeState,
  colorOf,
}: {
  network: PneumaticNetwork;
  layout: PneumaticLayout;
  solution: PneumaticSolution;
  runtimeState?: PneumaticRuntimeState;
  /** Color actual de un link (según el modo temperatura / presión). */
  colorOf: (linkId: string) => string;
}) {
  const { fillSpeed } = useSimSettings();
  const lengths = useMemo(
    () => Object.fromEntries(network.links.map((link) => [link.id, routeLength(layout.linkRoutes[link.id])])),
    [network, layout],
  );
  const order = useMemo(
    () => (runtimeState ? computeLinkOrder(network, runtimeState, solution, (id) => lengths[id]) : {}),
    [network, runtimeState, solution, lengths],
  );

  const [transitions, setTransitions] = useState<Record<string, FrontTransition>>({});
  const previous = useRef<{ order: Record<string, LinkOrder>; colors: Record<string, string> } | null>(null);
  const versionRef = useRef(0);

  // Colores del estado actual, para vaciar con el color que tenía cada link
  const colorOfRef = useRef(colorOf);
  useEffect(() => {
    colorOfRef.current = colorOf;
  });

  useEffect(() => {
    const prev = previous.current;
    const colors = Object.fromEntries(Object.keys(order).map((id) => [id, colorOfRef.current(id)]));
    previous.current = { order, colors };
    if (!prev || fillSpeed === "off") return;

    const added = Object.keys(order).filter((id) => !prev.order[id]);
    const removed = Object.keys(prev.order).filter((id) => !order[id]);
    if (added.length === 0 && removed.length === 0) return;

    const now = performance.now();
    const route = (id: string, reverse: boolean) => {
      const points = layout.linkRoutes[id];
      return toD(reverse ? [...points].reverse() : points);
    };
    const next: Record<string, FrontTransition> = {};
    // Cada frente arranca donde ocurrió el cambio: el link más cercano a la fuente
    const schedule = (ids: string[], source: Record<string, LinkOrder>, kind: "fill" | "drain") => {
      if (ids.length === 0) return;
      const speed = FRONT_SPEED[fillSpeed][kind];
      const base = Math.min(...ids.map((id) => source[id].arrival));
      for (const id of ids) {
        next[id] = {
          kind,
          d: route(id, source[id].reverse),
          length: lengths[id],
          startAt: now + ((source[id].arrival - base) / speed) * 1000,
          duration: (lengths[id] / speed) * 1000,
          color: kind === "drain" ? prev.colors[id] : undefined,
          version: ++versionRef.current,
        };
      }
    };
    schedule(added, order, "fill");
    schedule(removed, prev.order, "drain");
    // Sincroniza las animaciones con el cambio de estado de la red
    setTransitions((current) => ({ ...current, ...next }));
  }, [order, fillSpeed, layout, lengths]);

  const onDone = useCallback((linkId: string, version: number) => {
    setTransitions((current) => {
      if (current[linkId]?.version !== version) return current;
      const rest = { ...current };
      delete rest[linkId];
      return rest;
    });
  }, []);

  return { transitions: fillSpeed === "off" ? {} : transitions, onDone };
}

/** Lee el tramo visible [a, b] del overlay a partir de su estilo calculado. */
function readVisible(element: SVGPathElement): [number, number] | null {
  const style = getComputedStyle(element);
  const dash = parseFloat(style.strokeDasharray);
  const offset = parseFloat(style.strokeDashoffset);
  if (Number.isNaN(dash) || Number.isNaN(offset)) return null;
  return [-offset, -offset + dash];
}

const frame = (a: number, b: number, length: number): Keyframe => ({
  strokeDasharray: `${Math.max(0, b - a)} ${length * 2 + 1}`,
  strokeDashoffset: `${-a}`,
});

/**
 * Tramo de color que avanza (llenado) o se retira (vaciado) sobre un link. Si
 * la transición cambia a mitad de camino, sigue desde lo que estaba visible.
 */
export function FrontOverlay({
  linkId,
  transition,
  color,
  width,
  onDone,
}: {
  linkId: string;
  transition: FrontTransition;
  color: string;
  width: number;
  onDone: (linkId: string, version: number) => void;
}) {
  const ref = useRef<SVGPathElement>(null);
  const visible = useRef<[number, number] | null>(null);
  const { kind, length, startAt, duration, version } = transition;

  useLayoutEffect(() => {
    const element = ref.current;
    if (!element) return;
    const [a, b] = visible.current ?? (kind === "fill" ? [0, 0] : [0, length]);
    const keyframes =
      kind === "fill"
        ? // Aire nuevo desde aguas arriba: si se estaba vaciando, arranca de cero
          [frame(0, a > 0 ? 0 : b, length), frame(0, length, length)]
        : [frame(a, b, length), frame(b, b, length)];
    const animation = element.animate(keyframes, {
      duration: Math.max(1, duration),
      delay: Math.max(0, startAt - performance.now()),
      fill: "both",
      easing: "linear",
    });
    animation.onfinish = () => onDone(linkId, version);
    return () => {
      visible.current = readVisible(element);
      animation.cancel();
    };
  }, [kind, length, startAt, duration, version, linkId, onDone]);

  return (
    <path
      ref={ref}
      d={transition.d}
      className="pointer-events-none fill-none [stroke-linecap:round]"
      stroke={color}
      strokeWidth={width}
    />
  );
}
