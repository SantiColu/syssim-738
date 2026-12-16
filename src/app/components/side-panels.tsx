"use client";

import { useEffect, type ReactNode } from "react";
import { useAircraftVariant } from "../simulation/aircraft/aircraft-variant";
import { useSidePanel, type SidePanelId } from "../simulation/aircraft/side-panel-store";
import { FAULT_SYSTEMS, useActiveFaults } from "../simulation/faults/active-faults";
import { useActiveFuel } from "../simulation/fuel/active-fuel";
import { useFuel } from "../simulation/fuel/fuel-context";
import { TANK_CAPACITY_KG, type TankId } from "../simulation/fuel/fuel-system";
import { useFuelTp5 } from "../simulation/fuel-tp5/fuel-tp5-context";
import { TP5_TANK_CAPACITY_KG, TP5_TANK_INFO, type Tp5TankId } from "../simulation/fuel-tp5/fuel-system-tp5";
import { usePneumatic } from "../simulation/pneumatic/pneumatic-context";
import { PRESSURIZATION_TIME_SCALES, usePressurization } from "../simulation/pressurization/pressurization-context";
import { FlightPhaseSection } from "./flight-profile";
import { FUEL } from "./fuel-system-layer";
import { useGroundCart } from "./pack-mockup-layer";

/**
 * Paneles laterales que abren los botones de la izquierda del header y se
 * superponen al cockpit, sin tapar el esquema del sistema:
 * - Estado del avión: lo que el usuario le hace al avión desde afuera del
 *   esquema (fase de vuelo, fuentes de energía y carga de combustible).
 * - Fallas: las fallas activas de todos los sistemas, para verlas y sacarlas.
 */
export function SidePanels() {
  const { panel, close } = useSidePanel();

  useEffect(() => {
    if (!panel) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") close();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [panel, close]);

  return (
    <>
      <SidePanelShell id="state" title="AIRCRAFT STATE" label="Estado del avión">
        <Section title="FLIGHT PHASE">
          <FlightPhaseSection />
        </Section>
        <Section title="SOURCES">
          <SourcesSection />
        </Section>
        <FuelSection />
        <PressurizationSection />
      </SidePanelShell>
      <SidePanelShell id="faults" title="FAILURES" label="Fallas activas">
        <FaultsSection />
      </SidePanelShell>
    </>
  );
}

function SidePanelShell({ id, title, label, children }: { id: SidePanelId; title: string; label: string; children: ReactNode }) {
  const { panel, close } = useSidePanel();
  const open = panel === id;
  return (
    <aside
      id={`side-panel-${id}`}
      aria-label={label}
      inert={!open}
      className={`absolute inset-y-0 left-0 z-50 flex w-[min(30rem,calc(100vw-1rem))] flex-col border-r border-sim-border bg-sim-surface shadow-[10px_0_30px_rgba(0,0,0,0.6)] transition-transform duration-300 ease-out ${
        open ? "translate-x-0" : "-translate-x-[calc(100%+12px)]"
      }`}
    >
      <div className="flex h-7 shrink-0 items-center border-b border-sim-border-subtle px-3 text-sim-text-secondary">
        <span className="tracking-[0.14em]">{title}</span>
        <button
          type="button"
          onClick={close}
          aria-label={`Cerrar ${label.toLowerCase()}`}
          className="ml-auto h-6 w-6 cursor-pointer text-sim-text-muted hover:text-sim-text-strong"
        >
          ✕
        </button>
      </div>
      <div className="flex-1 overflow-y-auto">{children}</div>
    </aside>
  );
}

// ---------------------------------------------------------------------------
// Fallas activas

function FaultsSection() {
  const faults = useActiveFaults();
  if (faults.length === 0) {
    return (
      <div className="px-3 py-6 text-center text-[9px] text-sim-text-muted">
        <p className="text-sim-text-strong">Sin fallas activas</p>
        <p className="mt-1">Para inyectar una, hacé clic en el componente en el esquema (bomba, válvula, sensor, lazo de detección…).</p>
      </div>
    );
  }
  return (
    <>
      <div className="flex items-center border-b border-sim-border-subtle px-3 py-2">
        <span className="text-[9px] text-sim-text-strong">
          {faults.length} {faults.length === 1 ? "falla activa" : "fallas activas"}
        </span>
        <button
          type="button"
          onClick={() => faults.forEach((fault) => fault.clear())}
          className="ml-auto h-5 cursor-pointer border border-sim-border px-1.5 text-[8px] tracking-[0.12em] text-sim-text-muted hover:border-sim-accent hover:text-sim-text-strong"
        >
          CLEAR ALL
        </button>
      </div>
      {FAULT_SYSTEMS.map((system) => {
        const group = faults.filter((fault) => fault.system === system);
        if (group.length === 0) return null;
        return (
          <Section key={system} title={system}>
            <ul className="flex flex-col gap-1">
              {group.map((fault) => (
                <li key={fault.id} className="flex items-center gap-2 border border-amber-400/30 bg-amber-400/5 px-2 py-1">
                  <span className="size-1.5 shrink-0 rounded-full bg-amber-400" />
                  <span className="text-[9px] text-amber-200">{fault.label}</span>
                  <button
                    type="button"
                    onClick={fault.clear}
                    aria-label={`Sacar la falla: ${fault.label}`}
                    title="Sacar esta falla"
                    className="ml-auto size-5 shrink-0 cursor-pointer text-sim-text-muted hover:text-sim-text-strong"
                  >
                    ✕
                  </button>
                </li>
              ))}
            </ul>
          </Section>
        );
      })}
    </>
  );
}

function Section({ title, aside, children }: { title: string; aside?: ReactNode; children: ReactNode }) {
  return (
    <section className="border-b border-sim-border-subtle px-3 py-2.5">
      <div className="mb-2 flex items-center gap-2">
        <h2 className="text-[8px] font-normal tracking-[0.16em] text-sim-text-label">{title}</h2>
        {aside && <div className="ml-auto">{aside}</div>}
      </div>
      {children}
    </section>
  );
}

// ---------------------------------------------------------------------------
// Fuentes: motores, APU y equipos de tierra

/** Botón de una fuente: un punto que se enciende y su nombre. */
function SourceButton({
  label,
  on,
  tone,
  title,
  onClick,
}: {
  label: string;
  on: boolean;
  tone: "green" | "cyan";
  title: string;
  onClick: () => void;
}) {
  const active = tone === "green" ? "bg-sim-accent/15 text-sim-text-strong border-sim-accent/50" : "bg-sim-cyan/15 text-sim-cyan border-sim-cyan/50";
  const dot = tone === "green" ? "bg-sim-green shadow-[0_0_6px_var(--color-sim-green)]" : "bg-sim-cyan shadow-[0_0_6px_var(--color-sim-cyan)]";
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={onClick}
      title={title}
      className={`flex h-7 cursor-pointer select-none items-center gap-1.5 border px-2.5 text-[8px] tracking-[0.14em] transition-all active:scale-95 ${
        on ? active : "border-sim-border text-sim-text-muted hover:bg-sim-bg hover:text-sim-text"
      }`}
    >
      <span className={`size-1.5 rounded-full transition-all ${on ? dot : "bg-zinc-600"}`} />
      {label}
    </button>
  );
}

function SourcesSection() {
  const { sourcesState, toggleEng1, toggleEng2, toggleApu, toggleGndAir } = usePneumatic();
  // Arrancar necesita combustible: un fire switch tirado, una válvula trabada
  // o un manifold vacío no dejan arrancar el motor o la APU
  const fuel = useActiveFuel();
  const [groundCartConnected, toggleGroundCart] = useGroundCart();
  const stoppedTitle = (name: string, blocked: string | null) =>
    `${name} · ${blocked ? `no arranca: ${blocked}` : "Click para arrancar (start lever a IDLE)"}`;

  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap gap-1.5">
        <SourceButton
          label="ENG 1"
          tone="green"
          on={sourcesState.eng1Running}
          onClick={toggleEng1}
          title={
            sourcesState.eng1Running
              ? "Motor 1 encendido (Click para apagar: start lever a CUTOFF)"
              : stoppedTitle("Motor 1 apagado", fuel.engineStartBlocked("eng1"))
          }
        />
        <SourceButton
          label="ENG 2"
          tone="green"
          on={sourcesState.eng2Running}
          onClick={toggleEng2}
          title={
            sourcesState.eng2Running
              ? "Motor 2 encendido (Click para apagar: start lever a CUTOFF)"
              : stoppedTitle("Motor 2 apagado", fuel.engineStartBlocked("eng2"))
          }
        />
        <SourceButton
          label="APU"
          tone="green"
          on={sourcesState.apuRunning}
          onClick={toggleApu}
          title={sourcesState.apuRunning ? "APU encendida (Click para apagar)" : stoppedTitle("APU apagada", fuel.apuFuelCut)}
        />
      </div>
      <div className="flex flex-wrap gap-1.5">
        <SourceButton
          label="GND AIR"
          tone="cyan"
          on={sourcesState.gndAirConnected}
          onClick={toggleGndAir}
          title={sourcesState.gndAirConnected ? "Ground Air conectado (Click para desconectar)" : "Ground Air desconectado (Click para conectar)"}
        />
        <SourceButton
          label="GND COND"
          tone="cyan"
          on={groundCartConnected}
          onClick={toggleGroundCart}
          title={
            groundCartConnected
              ? "Aire acondicionado de tierra conectado al mix manifold (Click para desconectar)"
              : "Aire acondicionado de tierra desconectado (Click para conectar al mix manifold)"
          }
        />
        <SourceButton
          label="FUEL TRUCK"
          tone="cyan"
          on={fuel.fuelTruckConnected}
          onClick={() => fuel.dispatch({ type: "setFuelTruck", connected: !fuel.fuelTruckConnected })}
          title={
            fuel.fuelTruckConnected
              ? "Camión de combustible conectado a la estación de carga (Click para desconectar)"
              : "Camión de combustible desconectado (Click para conectar la manguera a la estación de carga del ala derecha)"
          }
        />
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Combustible: cantidad por tanque, según el modelo

interface TankRow {
  id: string;
  label: string;
  kg: number;
  capacity: number;
  step: number;
  set: (kg: number) => void;
}

/** Paso de los botones − / + (un atajo del simulador, como inyectar una falla). */
const ORIGINAL_STEP_KG: Record<TankId, number> = { tank1: 250, center: 1000, tank2: 250 };
const TP5_STEP_KG: Record<"inner" | "outer", number> = { inner: 500, outer: 250 };
const ORIGINAL_TANKS: { id: TankId; label: string }[] = [
  { id: "tank1", label: "TANK 1" },
  { id: "center", label: "CENTER" },
  { id: "tank2", label: "TANK 2" },
];
const TP5_TANKS: Tp5TankId[] = ["outer1", "inner1", "inner2", "outer2"];

function useTankRows(): TankRow[] {
  const { variant } = useAircraftVariant();
  const original = useFuel();
  const tp5 = useFuelTp5();
  if (variant === "tp5") {
    return TP5_TANKS.map((tank) => ({
      id: tank,
      label: TP5_TANK_INFO[tank].label,
      kg: tp5.state.quantityKg[tank],
      capacity: TP5_TANK_CAPACITY_KG[tank],
      step: TP5_STEP_KG[TP5_TANK_INFO[tank].kind],
      set: (kg) => tp5.dispatch({ type: "setQuantity", tank, kg }),
    }));
  }
  return ORIGINAL_TANKS.map(({ id, label }) => ({
    id,
    label,
    kg: original.state.quantityKg[id],
    capacity: TANK_CAPACITY_KG[id],
    step: ORIGINAL_STEP_KG[id],
    set: (kg) => original.dispatch({ type: "setQuantity", tank: id, kg }),
  }));
}

const formatKg = (kg: number) => Math.round(kg).toLocaleString("es-AR");

function StepButton({ sign, label, onClick }: { sign: -1 | 1; label: string; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      title={label}
      className="flex size-5 shrink-0 cursor-pointer items-center justify-center border border-sim-border text-sim-text-muted hover:border-sim-accent hover:text-sim-text-strong"
    >
      {sign > 0 ? "+" : "−"}
    </button>
  );
}

function FuelSection() {
  const rows = useTankRows();
  const { timeScale, timeScales, setTimeScale } = useActiveFuel();
  const nextTimeScale = timeScales[(timeScales.indexOf(timeScale) + 1) % timeScales.length];
  const total = rows.reduce((sum, row) => sum + row.kg, 0);
  const capacity = rows.reduce((sum, row) => sum + row.capacity, 0);
  const setAll = (fraction: number) => rows.forEach((row) => row.set(row.capacity * fraction));

  return (
    <Section
      title="FUEL"
      aside={
        <button
          type="button"
          onClick={() => setTimeScale(nextTimeScale)}
          title={`Velocidad del flujo de combustible: ×${timeScale} (consumo, carga, transferencia y barrido). Click para pasar a ×${nextTimeScale}`}
          className={`h-5 cursor-pointer border px-1.5 text-[8px] tabular-nums tracking-[0.12em] ${
            timeScale > 1 ? "border-sim-accent/50 bg-sim-accent/15 text-sim-text-strong" : "border-sim-border text-sim-text-muted hover:text-sim-text"
          }`}
        >
          FLOW ×{timeScale}
        </button>
      }
    >
      <div className="flex flex-col gap-1.5">
        {rows.map((row) => (
          <div key={row.id} className="grid grid-cols-[3.6rem_auto_minmax(0,1fr)_auto_5.6rem] items-center gap-1.5">
            <span className="text-[8px] tracking-[0.1em] text-sim-text-strong">{row.label}</span>
            <StepButton sign={-1} label={`Quitar ${row.step} kg en ${row.label}`} onClick={() => row.set(row.kg - row.step)} />
            <div
              className="h-2 border border-sim-border-subtle bg-sim-bg"
              role="meter"
              aria-label={`Combustible en ${row.label}`}
              aria-valuemin={0}
              aria-valuemax={row.capacity}
              aria-valuenow={Math.round(row.kg)}
            >
              <div className="h-full transition-[width] duration-300" style={{ width: `${(row.kg / row.capacity) * 100}%`, backgroundColor: FUEL }} />
            </div>
            <StepButton sign={1} label={`Agregar ${row.step} kg en ${row.label}`} onClick={() => row.set(row.kg + row.step)} />
            <span className="text-right text-[8px] tabular-nums text-sim-text-muted">
              {formatKg(row.kg)} <span className="text-sim-text-label">/ {formatKg(row.capacity)}</span>
            </span>
          </div>
        ))}
      </div>
      <div className="mt-2.5 flex items-center gap-1.5 border-t border-sim-border-subtle pt-2">
        <span className="text-[8px] tracking-[0.1em] text-sim-text-label">TOTAL</span>
        <span className="text-[9px] tabular-nums text-sim-text-strong">{formatKg(total)} kg</span>
        <div className="ml-auto flex gap-1">
          {[
            { label: "EMPTY", fraction: 0 },
            { label: "HALF", fraction: 0.5 },
            { label: "FULL", fraction: 1 },
          ].map(({ label, fraction }) => (
            <button
              key={label}
              type="button"
              onClick={() => setAll(fraction)}
              title={`Dejar todos los tanques ${fraction === 0 ? "vacíos" : fraction === 1 ? "llenos" : "a la mitad"} (${formatKg(capacity * fraction)} kg)`}
              className="h-5 cursor-pointer border border-sim-border px-1.5 text-[8px] tracking-[0.12em] text-sim-text-muted hover:bg-sim-bg hover:text-sim-text-strong"
            >
              {label}
            </button>
          ))}
        </div>
      </div>
    </Section>
  );
}

// ---------------------------------------------------------------------------
// Presurización: altitudes, presión diferencial y altitud de crucero del avión

const formatFeet = (feet: number) => `${Math.round(feet).toLocaleString("es-AR")} ft`;
const PRESSURIZATION_CAUTION_LABEL = {
  "auto-fail": "AUTO FAIL",
  "off-sched": "OFF SCHED DESCENT",
  "diff-press": "DIFF PRESS",
  "cabin-rate": "CABIN RATE",
} as const;

function Readout({ label, value, alert = false }: { label: string; value: string; alert?: boolean }) {
  return (
    <div className="flex flex-col border border-sim-border-subtle px-1.5 py-1">
      <span className="text-[7px] tracking-[0.12em] text-sim-text-label">{label}</span>
      <span className={`text-[9px] tabular-nums ${alert ? "text-amber-300" : "text-sim-text-strong"}`}>{value}</span>
    </div>
  );
}

function PressurizationSection() {
  const { state, indications: i, dispatch, timeScale, setTimeScale } = usePressurization();
  const nextTimeScale = PRESSURIZATION_TIME_SCALES[(PRESSURIZATION_TIME_SCALES.indexOf(timeScale) + 1) % PRESSURIZATION_TIME_SCALES.length];
  const cruiseStep = 1000;
  const inhibited = i.inhibitedCautions.map((id) => PRESSURIZATION_CAUTION_LABEL[id]);
  return (
    <Section
      title="PRESSURIZATION"
      aside={
        <button
          type="button"
          onClick={() => setTimeScale(nextTimeScale)}
          title={`Velocidad del vuelo: ×${timeScale} (el avión sube y baja, y la cabina lo sigue; el interruptor de la outflow en MAN no se acelera). Click para pasar a ×${nextTimeScale}`}
          className={`h-5 cursor-pointer border px-1.5 text-[8px] tabular-nums tracking-[0.12em] ${
            timeScale > 1 ? "border-sim-accent/50 bg-sim-accent/15 text-sim-text-strong" : "border-sim-border text-sim-text-muted hover:text-sim-text"
          }`}
        >
          FLIGHT ×{timeScale}
        </button>
      }
    >
      <div className="grid grid-cols-4 gap-1">
        <Readout label="AIRCRAFT" value={formatFeet(i.aircraftAltFt)} />
        <Readout label="CABIN" value={formatFeet(Math.max(0, i.cabinAltFt))} alert={i.cabinAltitudeLight} />
        <Readout label="DIFF PRESS" value={`${i.diffPsi.toFixed(2).replace(".", ",")} psi`} alert={i.diffPsi > 8.75} />
        <Readout label="CABIN RATE" value={`${Math.round(i.cabinRateFpm / 10) * 10} ft/min`} />
        <Readout label="OUTFLOW" value={`${Math.round(i.outflowPosition * 100)} %`} />
        <Readout label="CONTROL" value={state.mode === "MAN" ? "MAN" : i.controllerInControl ? `CPC ${i.controllerInControl}` : "—"} alert={state.mode !== "MAN" && i.controllerInControl === null} />
        <Readout label="PACKS" value={`${i.flows.inflow.toFixed(2).replace(".", ",")} kg/s`} />
        <Readout label="RELIEF" value={i.reliefOpening > 0 ? `${Math.round(i.reliefOpening * 100)} %` : i.negativeReliefOpening > 0 ? "NEG" : "—"} alert={i.reliefOpening > 0 || i.negativeReliefOpening > 0} />
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-1.5">
        <span className="text-[8px] tracking-[0.1em] text-sim-text-label" title="Altitud de crucero real del avión, aparte de FLT ALT del panel (que puede cargarse mal)">
          CRZ ALT
        </span>
        <StepButton sign={-1} label={`Bajar ${cruiseStep} ft la altitud de crucero`} onClick={() => dispatch({ type: "setCruiseAlt", altFt: state.cruiseAltFt - cruiseStep })} />
        <span className="min-w-16 text-center text-[9px] tabular-nums text-sim-text-strong">FL{String(Math.round(state.cruiseAltFt / 100)).padStart(3, "0")}</span>
        <StepButton sign={1} label={`Subir ${cruiseStep} ft la altitud de crucero`} onClick={() => dispatch({ type: "setCruiseAlt", altFt: state.cruiseAltFt + cruiseStep })} />
        {i.passOxyLight && (
          <button
            type="button"
            onClick={() => dispatch({ type: "resetMasks" })}
            title="Rearmar el sistema de oxígeno de pasajeros (mantenimiento). Sólo con la cabina debajo de 14 000 ft"
            className="ml-auto h-5 cursor-pointer border border-sim-border px-1.5 text-[8px] tracking-[0.12em] text-sim-text-muted hover:bg-sim-bg hover:text-sim-text-strong"
          >
            RESET PASS OXY
          </button>
        )}
      </div>
      {i.inhibition && (
        <p className="mt-1.5 text-[8px] text-sim-text-muted">
          Inhibición de {i.inhibition === "takeoff" ? "despegue" : "aterrizaje"} (TP6)
          {inhibited.length ? ` · guardadas: ${inhibited.join(", ")}` : ""}
        </p>
      )}
    </Section>
  );
}
