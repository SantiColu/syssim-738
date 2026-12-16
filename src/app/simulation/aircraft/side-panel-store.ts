"use client";

import { useSyncExternalStore } from "react";

/** Paneles laterales que abren los botones de la izquierda del header (uno a la vez). */
export type SidePanelId = "state" | "faults";

// Un store externo (como el de la fase de vuelo) porque los abre el header y
// los muestra la sección principal, que no comparten un padre cercano.
let current: SidePanelId | null = null;
const listeners = new Set<() => void>();
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};
const setPanel = (next: SidePanelId | null) => {
  if (next === current) return;
  current = next;
  listeners.forEach((listener) => listener());
};
const close = () => setPanel(null);
/** Abre ese panel, o lo cierra si ya estaba abierto. */
const toggle = (id: SidePanelId) => setPanel(current === id ? null : id);

export function useSidePanel() {
  const panel = useSyncExternalStore(
    subscribe,
    () => current,
    () => null,
  );
  return { panel, setPanel, toggle, close };
}
