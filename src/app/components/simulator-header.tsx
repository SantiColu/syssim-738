"use client";

import { Fragment, useEffect, useRef, useState, type ReactNode } from "react";
import { AIRCRAFT_VARIANTS, useAircraftVariant } from "../simulation/aircraft/aircraft-variant";
import { useSidePanel, type SidePanelId } from "../simulation/aircraft/side-panel-store";
import { useActiveFaults } from "../simulation/faults/active-faults";
import { setSimSetting, useSimSettings, type FillSpeed } from "../simulation/sim-settings-store";
import { SYSTEM_TABS, useSystemTab } from "./system-tab-context";


/** ORIGINAL / TP5: which fuel system the airplane has. */
function VariantSwitch() {
  const { variant, setVariant } = useAircraftVariant();
  return (
    <div
      className="my-1.5 mr-2.5 ml-auto flex shrink-0 items-stretch border border-sim-border text-[8px] tracking-[0.12em] max-[560px]:text-[7px]"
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
    <div ref={rootRef} className="relative flex">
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

/** Botón con texto que abre y cierra uno de los paneles laterales. */
function SidePanelButton({ id, label, title, icon, badge }: { id: SidePanelId; label: string; title: string; icon: ReactNode; badge?: ReactNode }) {
  const { panel, toggle } = useSidePanel();
  const open = panel === id;
  return (
    <button
      type="button"
      onClick={() => toggle(id)}
      aria-expanded={open}
      aria-controls={`side-panel-${id}`}
      title={title}
      className={`flex shrink-0 cursor-pointer items-center gap-1.5 border-0 border-r border-sim-border-subtle bg-transparent px-3 text-[9px] tracking-[0.12em] transition-colors hover:bg-white/5 hover:text-sim-text-strong max-[700px]:px-2.5 ${
        open ? "bg-sim-accent/15 text-sim-accent shadow-[inset_0_-2px_var(--color-sim-accent)]" : "text-sim-text-muted"
      }`}
    >
      <svg viewBox="0 0 24 24" className="size-3.5 shrink-0" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        {icon}
      </svg>
      {/* En pantallas angostas queda solo el icono */}
      <span className="max-[700px]:sr-only">{label}</span>
      {badge}
    </button>
  );
}

/** ESTADO y FALLAS: los paneles del escenario, a la izquierda del header. */
function SidePanelButtons() {
  const faultCount = useActiveFaults().length;
  return (
    <div className="flex shrink-0">
      <SidePanelButton
        id="state"
        label="STATE"
        title="Estado del avión: fase de vuelo, fuentes y combustible"
        icon={
          <>
            {/* Tres líneas con un deslizador cada una: los ajustes del escenario */}
            <path d="M4 6h16M4 12h16M4 18h16" />
            <circle cx="9" cy="6" r="2" className="fill-sim-bg" />
            <circle cx="15" cy="12" r="2" className="fill-sim-bg" />
            <circle cx="7" cy="18" r="2" className="fill-sim-bg" />
          </>
        }
      />
      <SidePanelButton
        id="faults"
        label="FAILURES"
        title={faultCount > 0 ? `Fallas activas: ${faultCount}` : "Fallas: ninguna activa"}
        icon={
          <>
            <path d="M12 3 2.5 20h19L12 3Z" />
            <path d="M12 10v4M12 17h.01" />
          </>
        }
        badge={
          faultCount > 0 && (
            <span className="min-w-3.5 bg-amber-400 px-1 text-center text-[8px] font-bold tabular-nums tracking-normal text-zinc-900">{faultCount}</span>
          )
        }
      />
    </div>
  );
}

export function SimulatorHeader() {
  const { isActive, toggleTab } = useSystemTab();
  return (
    <header className="border-b border-sim-border-subtle bg-sim-bg">
      {/* Franja del título, angosta, arriba de la barra de controles */}
      <div className="flex h-5 items-center gap-2 border-b border-sim-border-subtle px-3 text-[8px] tracking-[0.13em]">
        <strong className="font-bold text-sim-text-strong">AIRPLANE SYSTEM SIMULATOR</strong>
        <span className="text-sim-text-label max-[560px]:hidden">·</span>
        <span className="text-sim-text-muted max-[560px]:hidden">B737-800 NG · CFM56-7B26</span>
      </div>
      <div className="flex h-9">
        <SidePanelButtons />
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
        {/* Selector de modelo provisorio: a la derecha, junto a ajustes, hasta que se saque */}
        <VariantSwitch />
        <SettingsMenu />
      </div>
    </header>
  );
}
