"use client";

import { useRef, useState } from "react";
import { AircraftSideSchematic } from "./aircraft-side-schematic";
import { PanelExportButton } from "./panel-export-button";
import { PneumaticSchematic } from "./pneumatic-schematic";


type SystemView = "main" | "side";

export function SystemPanel() {
  const panelRef = useRef<HTMLElement>(null);
  const [activeView] = useState<SystemView>("main");
  // Las fuentes (motores, APU, aire de tierra, camión) viven en el panel de estado del avión

  return (
    <section
      ref={panelRef}
      className="relative size-full overflow-hidden bg-sim-bg bg-[linear-gradient(var(--color-sim-grid)_1px,transparent_1px),linear-gradient(90deg,var(--color-sim-grid)_1px,transparent_1px)] bg-size-[20px_20px]"
      aria-label="Vistas del sistema neumático del avión"
    >
      <PanelExportButton
        panelRef={panelRef}
        fileName={`system-${activeView}-panel.png`}
        label="panel SYSTEM"
        className="top-2 left-2.5"
      />
      {/* Center View Switcher Tabs: MAIN / SIDE */}
      {/* <div
        className="absolute top-2 left-1/2 z-40 flex -translate-x-1/2 border border-sim-border bg-sim-surface text-[7px] tracking-[0.14em] text-sim-text-muted shadow-lg"
        role="tablist"
        aria-label="Vista del avión"
      >
        {systemViews.map((view, index) => {
          const isActive = activeView === view.id;

          return (
            <button
              key={view.id}
              className={`h-7 min-w-15 cursor-pointer px-3 transition-colors first:border-r first:border-sim-border hover:bg-sim-bg hover:text-sim-text-strong ${
                isActive
                  ? "bg-sim-accent/15 text-sim-accent shadow-[inset_0_-2px_var(--color-sim-accent)]"
                  : "bg-transparent"
              }`}
              type="button"
              role="tab"
              aria-selected={isActive}
              aria-controls={`system-view-${view.id}`}
              id={`system-tab-${view.id}`}
              tabIndex={isActive ? 0 : -1}
              onClick={() => setActiveView(view.id)}
              onKeyDown={(event) => handleTabKeyDown(event, index)}
            >
              {view.label}
            </button>
          );
        })}
      </div> */}

      <div
        className="size-full"
        id="system-view-main"
        role="tabpanel"
        aria-labelledby="system-tab-main"
        hidden={activeView !== "main"}
      >
        <PneumaticSchematic />
      </div>
      <div
        className="size-full"
        id="system-view-side"
        role="tabpanel"
        aria-labelledby="system-tab-side"
        hidden={activeView !== "side"}
      >
        <AircraftSideSchematic />
      </div>
    </section>
  );
}
