"use client";

import { Fragment, useEffect, useRef, useState } from "react";
import { AIRCRAFT_VARIANTS, useAircraftVariant } from "../simulation/aircraft/aircraft-variant";
import { setSimSetting, useSimSettings, type FillSpeed } from "../simulation/sim-settings-store";
import { SYSTEM_TABS, useSystemTab } from "./system-tab-context";

const Icon = ({ children }: { children: React.ReactNode }) => (
  <span className="mr-1.75 text-sim-accent">{children}</span>
);

/** ORIGINAL / TP5: which fuel system the airplane has. */
function VariantSwitch() {
  const { variant, setVariant } = useAircraftVariant();
  return (
    <div
      className="my-1.5 flex shrink-0 items-stretch border border-sim-border text-[8px] tracking-[0.12em] max-[560px]:text-[7px]"
      role="radiogroup"
      aria-label="Versión del avión"
    >
      {AIRCRAFT_VARIANTS.map(({ id, label, description }) => {
        const selected = variant === id;
        return (
          <button
            key={id}
            type="button"
            role="radio"
            aria-checked={selected}
            title={description}
            onClick={() => setVariant(id)}
            className={`cursor-pointer px-2.5 transition-colors first:border-r first:border-sim-border max-[560px]:px-1.5 ${
              selected
                ? "bg-sim-accent/15 text-sim-accent shadow-[inset_0_-2px_var(--color-sim-accent)]"
                : "text-sim-text-muted hover:bg-white/5 hover:text-sim-text-strong"
            }`}
          >
            {label}
          </button>
        );
      })}
    </div>
  );
}
type ToggleSetting = "flowAnimation" | "valveTravel";

const TOGGLE_ROWS: { key: ToggleSetting; label: string; hint: string }[] = [
  { key: "flowAnimation", label: "FLOW ANIMATION", hint: "Trazos animados sobre las líneas con caudal" },
  { key: "valveTravel", label: "VALVE TRAVEL", hint: "Las válvulas tardan en recorrer su carrera" },
];

const FILL_SPEEDS: { value: FillSpeed; label: string }[] = [
  { value: "off", label: "OFF" },
  { value: "slow", label: "SLOW" },
  { value: "fast", label: "FAST" },
];

/** Velocidad del frente de presión: selector segmentado de tres posiciones. */
function FillSpeedRow({ value }: { value: FillSpeed }) {
  return (
    <div className="flex items-center justify-between gap-3 px-3 py-1.5">
      <span>
        <span className="block text-[8.5px] tracking-[0.1em] text-sim-text-strong">FILL ANIMATION</span>
        <span className="block text-[7px] text-sim-text-muted">El aire avanza por los ductos al abrir una válvula</span>
      </span>
      <div className="flex shrink-0" role="radiogroup" aria-label="Velocidad del llenado de los ductos">
        {FILL_SPEEDS.map((option) => (
          <button
            key={option.value}
            type="button"
            role="radio"
            aria-checked={value === option.value}
            onClick={() => setSimSetting("fillSpeed", option.value)}
            className={`-ml-px h-4.5 cursor-pointer border px-1.5 text-[6.5px] tracking-wider transition-colors first:ml-0 ${
              value === option.value
                ? "relative border-sim-accent bg-sim-accent/15 text-sim-text-strong"
                : "border-sim-border bg-transparent text-sim-text-muted hover:bg-white/5 hover:text-sim-text-strong"
            }`}
          >
            {option.label}
          </button>
        ))}
      </div>
    </div>
  );
}

/** Engranaje en la esquina superior derecha: ajustes globales del simulador. */
function SettingsMenu() {
  const settings = useSimSettings();
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  // Se cierra con un clic afuera o con Escape
  useEffect(() => {
    if (!open) return;
    const handlePointer = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    document.addEventListener("pointerdown", handlePointer);
    document.addEventListener("keydown", handleKey);
    return () => {
      document.removeEventListener("pointerdown", handlePointer);
      document.removeEventListener("keydown", handleKey);
    };
  }, [open]);

  return (
    <div ref={rootRef} className="relative ml-auto flex">
      <button
        type="button"
        aria-label="Ajustes"
        aria-expanded={open}
        aria-haspopup="true"
        onClick={() => setOpen((current) => !current)}
        className={`flex w-9 cursor-pointer items-center justify-center border-0 border-l border-sim-border-subtle bg-transparent hover:bg-white/5 hover:text-sim-text-strong ${
          open ? "bg-white/5 text-sim-text-strong" : "text-sim-text-muted"
        }`}
      >
        <svg viewBox="0 0 24 24" className="size-3.5" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
          <circle cx="12" cy="12" r="3" />
          <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33h0a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51h0a1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82v0a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" />
        </svg>
      </button>

      {open && (
        <div
          role="menu"
          aria-label="Ajustes del simulador"
          className="absolute top-full right-0 z-50 mt-px w-64 border border-sim-border bg-sim-surface py-1.5 shadow-xl"
        >
          <div className="px-3 pb-1.5 text-[7px] tracking-[0.16em] text-sim-text-label">SETTINGS</div>
          {TOGGLE_ROWS.map(({ key, label, hint }, index) => (
            <Fragment key={key}>
              {/* El llenado va entre las dos animaciones y el recorrido de válvulas */}
              {index === 1 && <FillSpeedRow value={settings.fillSpeed} />}
              <button
                type="button"
                role="menuitemcheckbox"
                aria-checked={settings[key]}
                onClick={() => setSimSetting(key, !settings[key])}
                className="flex w-full cursor-pointer items-center justify-between gap-3 border-0 bg-transparent px-3 py-1.5 text-left hover:bg-white/5"
              >
                <span>
                  <span className="block text-[8.5px] tracking-[0.1em] text-sim-text-strong">{label}</span>
                  <span className="block text-[7px] text-sim-text-muted">{hint}</span>
                </span>
                {/* Interruptor tipo pill */}
                <span
                  aria-hidden="true"
                  className={`relative h-3 w-5.5 shrink-0 rounded-full border transition-colors ${
                    settings[key] ? "border-sim-accent bg-sim-accent/30" : "border-sim-border bg-transparent"
                  }`}
                >
                  <span
                    className={`absolute top-1/2 size-2 -translate-y-1/2 rounded-full transition-all ${
                      settings[key] ? "left-2.75 bg-sim-accent" : "left-0.5 bg-sim-text-muted"
                    }`}
                  />
                </span>
              </button>
            </Fragment>
          ))}
        </div>
      )}
    </div>
  );
}

export function SimulatorHeader() {
  const { isActive, toggleTab } = useSystemTab();
  return (
    <header className="border-b border-sim-border-subtle bg-sim-bg">
      <div className="flex h-9 gap-3.75 border-b border-sim-border-subtle">
        <div className="flex items-center gap-2 pl-3.5 text-sim-text-strong max-[560px]:pl-1.75">
          <span>
            <strong className="block text-[11px] tracking-[0.13em] max-[560px]:text-[8px]">
              AIRPLANE SYSTEM SIMULATOR
            </strong>
            <small className="block text-[8px] text-sim-text-muted">
              B737-800 NG · CFM56-7B26
            </small>
          </span>
        </div>
        <VariantSwitch />
        <nav
          className="flex h-9 max-[900px]:hidden [&>button]:border-0 [&>button]:border-r [&>button]:border-sim-border-subtle [&>button]:bg-transparent [&>button]:px-6.75 [&>button]:text-[9px] [&>button]:tracking-[0.1em] [&>button]:text-sim-text-muted"
          aria-label="Secciones"
        >
          {SYSTEM_TABS.map((tab) => (
            <button
              key={tab.id}
              type="button"
              aria-pressed={isActive(tab.id)}
              onClick={() => toggleTab(tab.id)}
              className={`cursor-pointer hover:text-sim-text-strong ${
                isActive(tab.id)
                  ? "border-b! border-b-sim-accent! bg-white/5! text-sim-text-strong!"
                  : ""
              }`}
            >
              {tab.label}
            </button>
          ))}
        </nav>
        <SettingsMenu />
      </div>
      <div className="hidden min-[900px]:flex h-10.25 items-center [&>button]:h-8.5 [&>button]:border-0 [&>button]:border-r [&>button]:border-sim-border-subtle [&>button]:bg-transparent [&>button]:px-3.25 [&>button]:text-[9px] [&>button]:tracking-[0.1em] [&>button]:text-sim-text-muted">
        <button className="ml-2.5">
          <Icon>△</Icon> INSERT FAILURE
        </button>
      </div>
    </header>
  );
}
