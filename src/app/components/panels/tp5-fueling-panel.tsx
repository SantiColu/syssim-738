"use client";

import { useFuelTp5 } from "../../simulation/fuel-tp5/fuel-tp5-context";
import { TP5_TANK_INFO, type Tp5TankId } from "../../simulation/fuel-tp5/fuel-system-tp5";
import { Screw, SevenSegmentDisplay } from "./panel-parts";
import { AircraftToggleSwitch } from "./switches";

/** Tamaño intrínseco, para el popover del plan view. */
export const TP5_FUELING_PANEL_SIZE = { width: 380, height: 210 } as const;

// De izquierda a derecha como se ve bajo el ala derecha (como el P15 del original)
const PANEL_TANKS: Tp5TankId[] = ["outer2", "inner2", "inner1", "outer1"];

function TankColumn({ tank }: { tank: Tp5TankId }) {
  const { state, indications, dispatch } = useFuelTp5();
  const { fueling } = indications;
  const { label } = TP5_TANK_INFO[tank];
  const open = state.fuelingValveSwitches[tank];
  const lit = fueling.valveLightLit[tank];
  const set = (next: boolean) => {
    if (next !== open) dispatch({ type: "setFuelingValveSwitch", tank, open: next });
  };
  const kg = Math.round(indications.quantityKg[tank]);
  return (
    <div className="fueling-column">
      <span
        className={`fueling-valve-light${lit ? " lit" : ""}`}
        role="status"
        title={`VALVE POSITION · ${label}: ${
          lit ? "ENCENDIDA (válvula energizada y el tanque no está lleno)" : "apagada (switch CLOSED, tanque lleno o panel sin energía)"
        }${fueling.valveOpen[tank] ? " · cargando" : ""}`}
      />
      <span className="fp-label fueling-small">OPEN</span>
      <div title={`Válvula de carga ${label}: ${open ? "OPEN" : "CLOSED"} (clic o rueda)`}>
        <AircraftToggleSwitch
          position={open ? "UP" : "DOWN"}
          onClick={() => set(!open)}
          onWheelStep={(direction) => set(direction < 0)}
          size={30}
        />
      </div>
      <span className="fp-label fueling-small">CLOSED</span>
      <div className="fueling-gage" role="status" title={`FUEL QTY ${label}: ${kg} kg`}>
        <span className="fueling-gage-title">FUEL QTY</span>
        <SevenSegmentDisplay className="fueling-gage-value" text={fueling.panelPowered ? String(kg) : null} digits={5} />
        <span className="fueling-gage-unit">KG</span>
      </div>
      <span className="fp-label fueling-tank">{label}</span>
    </div>
  );
}

/**
 * Panel de carga del TP5 (componente 11): una válvula por tanque con su luz
 * y su indicador de cantidad. Abrir la puerta lo energiza; cada válvula se
 * cierra sola con su tanque lleno (interruptor de nivel alto).
 */
export function Tp5FuelingPanel() {
  const { indications } = useFuelTp5();
  return (
    <section
      className={`aircraft-panel fueling-panel tp5${indications.fueling.panelPowered ? " powered" : ""}`}
      aria-label="Panel de carga del TP5"
    >
      <div className="fueling-title">
        <span className="fp-label">VALVE&nbsp;&nbsp;POSITION&nbsp;&nbsp;LIGHTS</span>
      </div>
      <div className="fueling-tanks">
        {PANEL_TANKS.map((tank) => (
          <TankColumn key={tank} tank={tank} />
        ))}
      </div>
      <Screw className="s1" />
      <Screw className="s2" />
      <Screw className="s3" />
      <Screw className="s4" />
    </section>
  );
}
