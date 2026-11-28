"use client";

// Frente de presión para las líneas dibujadas a mano (ECS, FUEL, FIRE), que no
// forman un grafo como la red neumática. El orden sale de la geometría: una
// línea que se presuriza arranca su llenado cuando termina de llenarse la que
// la alimenta (su extremo aguas arriba cae sobre ella, o cerca de su final si
// entre las dos hay un componente). Al despresurizarse, espera a que se vacíe
// la que la alimentaba. Sólo visual: la simulación no espera.

import { useCallback, useEffect, useId, useRef, useState } from "react";
import { useSimSettings } from "../simulation/sim-settings-store";
import { FRONT_SPEED, type FrontTransition } from "./pressure-front";

type P = [number, number];

/** Sistemas separados: una línea de combustible no alimenta a un ducto de aire. */
export type FrontGroup = "ecs" | "fuel" | "fire";

/** La entrada de una línea toca el trazo de otra a esta distancia. */
const TOUCH = 0.8;
/** Hueco máximo de un componente (válvula, intercambiador, el mix manifold) entre dos líneas. */
const COMPONENT_GAP = 5.5;
/** Si el orden se traba (lazos), la línea arranca igual después de esto. */
const MAX_WAIT_MS = 2500;

interface Entry {
  group: FrontGroup;
  /** Tramos orientados aguas arriba → aguas abajo. */
  runs: P[][];
  active: boolean;
  /** Tiene aire: terminó de llenarse y todavía no terminó de vaciarse. */
  wet: boolean;
  pending: "fill" | "drain" | null;
  pendingSince: number;
  /** Líneas que la alimentan, calculadas una vez por cambio de estado. */
  feeders: string[] | null;
  tryStart: () => void;
}

const entries = new Map<string, Entry>();

function notifyAll() {
  for (const entry of entries.values()) if (entry.pending) entry.tryStart();
}

// Red de seguridad para lazos que se esperan entre sí: mientras haya líneas
// pendientes, se reintenta cada medio segundo (y arrancan al vencer MAX_WAIT_MS)
let watchdog: ReturnType<typeof setInterval> | null = null;
function ensureWatchdog() {
  if (watchdog) return;
  watchdog = setInterval(() => {
    notifyAll();
    if (![...entries.values()].some((entry) => entry.pending) && watchdog) {
      clearInterval(watchdog);
      watchdog = null;
    }
  }, 500);
}

function distanceToSegment([px, py]: P, [ax, ay]: P, [bx, by]: P) {
  const dx = bx - ax;
  const dy = by - ay;
  const t = dx || dy ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy))) : 0;
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

const near = (a: P, b: P, tolerance: number) => Math.hypot(a[0] - b[0], a[1] - b[1]) <= tolerance;

/** ¿La línea `other` alimenta el punto de entrada `inlet`? */
function feeds(other: Entry, inlet: P) {
  return other.runs.some((run) => {
    // Una hermana que sale del mismo punto no la alimenta
    if (near(run[0], inlet, TOUCH)) return false;
    if (near(run[run.length - 1], inlet, COMPONENT_GAP)) return true;
    return run.slice(1).some((point, i) => distanceToSegment(inlet, run[i], point) <= TOUCH);
  });
}

function findFeeders(id: string, entry: Entry) {
  const inlets = entry.runs.map((run) => run[0]);
  return [...entries]
    .filter(([otherId, other]) => otherId !== id && other.group === entry.group && inlets.some((inlet) => feeds(other, inlet)))
    .map(([otherId]) => otherId);
}

const routeLength = (run: P[]) => run.slice(1).reduce((sum, point, i) => sum + Math.hypot(point[0] - run[i][0], point[1] - run[i][1]), 0);
const toD = (run: P[]) => run.map(([x, y], i) => `${i ? "L" : "M"}${x} ${y}`).join(" ");

/**
 * Frente de una línea dibujada a mano. Devuelve una transición por tramo (para
 * `FrontOverlay`) mientras se llena o se vacía, y `null` el resto del tiempo.
 */
export function useLineFront({
  group,
  runs,
  active,
  color,
  enabled = true,
}: {
  group: FrontGroup;
  runs: P[][];
  active: boolean;
  /** Color actual de la línea; al vaciarse usa el último que tuvo con aire. */
  color: string;
  /** Las líneas que se dibujan en dos pasadas (casing y núcleo) se registran una vez. */
  enabled?: boolean;
}) {
  const id = useId();
  const { fillSpeed } = useSimSettings();
  const [transitions, setTransitions] = useState<FrontTransition[] | null>(null);
  const runsRef = useRef(runs);
  const speedRef = useRef(fillSpeed);
  const versionRef = useRef(0);
  const lastColor = useRef(color);
  useEffect(() => {
    runsRef.current = runs;
    speedRef.current = fillSpeed;
    if (active) lastColor.current = color;
  });

  // Registro mientras la línea está montada
  useEffect(() => {
    if (!enabled) return;
    const entry: Entry = {
      group,
      runs: runsRef.current,
      active,
      wet: active,
      pending: null,
      pendingSince: 0,
      feeders: null,
      tryStart: () => {},
    };
    entry.tryStart = () => {
      if (!entry.pending) return;
      entry.feeders ??= findFeeders(id, entry);
      const feeders = entry.feeders.map((feederId) => entries.get(feederId)).filter((f): f is Entry => Boolean(f));
      const waited = performance.now() - entry.pendingSince > MAX_WAIT_MS;
      let ready: boolean;
      if (entry.pending === "fill") {
        // Arranca cuando una línea activa que la alimenta ya tiene aire, o si
        // ninguna activa la alimenta (es el comienzo del tramo presurizado)
        const activeFeeders = feeders.filter((f) => f.active);
        ready = waited || activeFeeders.length === 0 || activeFeeders.some((f) => f.wet);
      } else {
        // Se vacía cuando se vació lo que la alimentaba; si sigue alimentada por
        // una línea activa, lo que se cerró está en su entrada: se vacía ya
        ready = waited || !feeders.some((f) => f.wet && !f.active);
      }
      if (!ready) return;
      const kind = entry.pending;
      entry.pending = null;
      const speed = speedRef.current === "off" ? null : FRONT_SPEED[speedRef.current][kind];
      if (!speed) {
        entry.wet = kind === "fill";
        queueMicrotask(notifyAll);
        return;
      }
      const now = performance.now();
      const version = ++versionRef.current;
      setTransitions(
        entry.runs
          .filter((run) => run.length > 1)
          .map((run) => {
            const length = routeLength(run);
            return {
              kind,
              d: toD(run),
              length,
              startAt: now,
              duration: (length / speed) * 1000,
              color: kind === "drain" ? lastColor.current : undefined,
              version,
            };
          }),
      );
    };
    entries.set(id, entry);
    return () => {
      entries.delete(id);
      for (const other of entries.values()) other.feeders = null;
    };
    // El registro se crea una vez; los cambios de estado van por el efecto de abajo
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, enabled, group]);

  // Cambio de estado: queda pendiente hasta que la línea que la alimenta esté lista
  const lastActive = useRef(active);
  useEffect(() => {
    const entry = entries.get(id);
    if (!entry || lastActive.current === active) return;
    lastActive.current = active;
    entry.active = active;
    entry.runs = runsRef.current;
    entry.feeders = null;
    if (speedRef.current === "off") {
      entry.wet = active;
      entry.pending = null;
      queueMicrotask(notifyAll);
      return;
    }
    entry.pending = active ? "fill" : "drain";
    entry.pendingSince = performance.now();
    entry.tryStart();
    ensureWatchdog();
    // Las que esperaban a esta línea pueden reaccionar a su nuevo estado
    queueMicrotask(notifyAll);
  }, [id, active]);

  // Cuántos tramos de la transición actual terminaron
  const finished = useRef<{ version: number; runs: Set<string> }>({ version: 0, runs: new Set() });
  const transitionsRef = useRef(transitions);
  useEffect(() => {
    transitionsRef.current = transitions;
  });
  const onDone = useCallback(
    (runId: string, version: number) => {
      const current = transitionsRef.current;
      if (!current || current[0]?.version !== version) return;
      if (finished.current.version !== version) finished.current = { version, runs: new Set() };
      finished.current.runs.add(runId);
      if (finished.current.runs.size < current.length) return;
      const entry = entries.get(id);
      if (entry) entry.wet = current[0].kind === "fill";
      setTransitions(null);
      queueMicrotask(notifyAll);
    },
    [id],
  );

  return { transitions: fillSpeed === "off" ? null : transitions, onDone, id };
}
