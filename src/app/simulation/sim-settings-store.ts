"use client";

// Ajustes de visualización y de ritmo del simulador, compartidos por toda la
// app. No cambian la lógica de los sistemas: sólo cómo se dibujan y si los
// actuadores tardan en recorrer su carrera.

import { useSyncExternalStore } from "react";

export type FillSpeed = "off" | "slow" | "fast";

export interface SimSettings {
  /** Trazos animados que recorren las líneas con caudal (combustible, agente). */
  flowAnimation: boolean;
  /** Velocidad con que el aire avanza por los ductos al presurizarlos y se retira al cerrarlos. */
  fillSpeed: FillSpeed;
  /** Las válvulas motorizadas tardan en recorrer su carrera (luces en tránsito). */
  valveTravel: boolean;
}

const DEFAULT_SETTINGS: SimSettings = { flowAnimation: true, fillSpeed: "slow", valveTravel: true };
const STORAGE_KEY = "syssim.settings";

// El navegador puede bloquear localStorage (modo privado, datos bloqueados):
// en ese caso los ajustes sólo duran la sesión.
function loadSettings(): SimSettings {
  if (typeof window === "undefined") return DEFAULT_SETTINGS;
  try {
    const { fillAnimation, ...stored } = JSON.parse(window.localStorage.getItem(STORAGE_KEY) ?? "{}");
    // Versión anterior: fillAnimation era un booleano
    if (fillAnimation === false && stored.fillSpeed === undefined) stored.fillSpeed = "off";
    return { ...DEFAULT_SETTINGS, ...stored };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

let state: SimSettings = loadSettings();
const listeners = new Set<() => void>();

export function subscribeSimSettings(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Lectura fuera de React (stores con su propio motor, como la outflow valve). */
export const getSimSettings = () => state;

export function setSimSetting<K extends keyof SimSettings>(key: K, value: SimSettings[K]) {
  state = { ...state, [key]: value };
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Sin almacenamiento: el ajuste vale hasta recargar
  }
  listeners.forEach((listener) => listener());
}

export function useSimSettings(): SimSettings {
  // En el servidor (y al hidratar) se usan los valores por defecto
  return useSyncExternalStore(subscribeSimSettings, getSimSettings, () => DEFAULT_SETTINGS);
}
