"use client";

import type { EngineId } from "../../simulation/fire/fire-protection";
import { useFuelTp5 } from "../../simulation/fuel-tp5/fuel-tp5-context";
import {
  TP5_ALERTS,
  TP5_PUMPS,
  TP5_TRANSFER,
  XFER_START_KG,
  type FeedSide,
  type Tp5PumpId,
  type Tp5TransferValveId,
  type ValveLight,
} from "../../simulation/fuel-tp5/fuel-system-tp5";
import { FuelLight, FuelTempGauge, LIGHT_TEXT, MimicChannels } from "./fuel-panel";
import { Screw } from "./panel-parts";
import { AircraftToggleSwitch } from "./switches";

function PumpSwitch({ pump }: { pump: Tp5PumpId }) {
  const { state, indications, dispatch } = useFuelTp5();
  const { label } = TP5_PUMPS[pump];
  const on = state.pumpSwitches[pump];
  const lit = indications.pumps[pump].lowPressureLit;
  const set = (next: boolean) => {
    if (next !== on) dispatch({ type: "setPumpSwitch", pump, on: next });
  };
  return (
    <div className={`fuel-pump tp5-pump-${pump}`}>
      <FuelLight
        lines={["LOW", "PRESSURE"]}
        color="amber"
        state={lit}
        title={`LOW PRESSURE · bomba ${label}: ${lit ? "ENCENDIDA (presión de salida baja" + (on ? ")" : " o switch en OFF)") : "apagada"}\n${TP5_ALERTS.lowPressure.cause}`}
      />
      <div title={`FUEL PUMP ${label}: ${on ? "ON" : "OFF"} (clic o rueda para cambiar)`}>
        <AircraftToggleSwitch
          position={on ? "DOWN" : "UP"}
          onClick={() => set(!on)}
          onWheelStep={(direction) => set(direction > 0)}
          size={34}
        />
      </div>
    </div>
  );
}

function CrossfeedSelector() {
  const { state, dispatch } = useFuelTp5();
  const open = state.crossfeedSelector;
  return (
    <button
      type="button"
      className={`fuel-crossfeed${open ? " open" : ""}`}
      aria-pressed={open}
      aria-label={`CROSSFEED selector, ${open ? "open" : "closed"}`}
      title={`CROSSFEED: ${open ? "ABIERTO (une los colectores de los dos lados)" : "CERRADO"}. Clic para ${open ? "cerrar" : "abrir"}`}
      onClick={() => dispatch({ type: "setCrossfeed", open: !open })}
    >
      <span className="fuel-crossfeed-bar" />
    </button>
  );
}

function EngineValveLights({ engine }: { engine: EngineId }) {
  const { indications } = useFuelTp5();
  const n = engine === "eng1" ? 1 : 2;
  const { engineValveLight, sparValveLight } = indications.engines[engine];
  const valveTitle = (name: string, light: ValveLight) =>
    `${name} · motor ${n}: ${LIGHT_TEXT[light]} (tenue: cerrada; brillante: en tránsito o en desacuerdo con la start lever / fire switch; apagada: abierta)`;
  return (
    <div className={`fuel-valve-lights eng${n}`}>
      <FuelLight lines={["ENG VALVE", "CLOSED"]} color="blue" state={engineValveLight} title={valveTitle("ENG VALVE CLOSED", engineValveLight)} />
      <FuelLight lines={["SPAR VALVE", "CLOSED"]} color="blue" state={sparValveLight} title={valveTitle("SPAR VALVE CLOSED (válvula de corte del motor)", sparValveLight)} />
    </div>
  );
}

/** Luces de las dos válvulas de transferencia de un lado, XFER FAIL y el switch AUTO / OPEN. */
function TransferControls({ side }: { side: FeedSide }) {
  const { state, indications, dispatch } = useFuelTp5();
  const n = side === "left" ? 1 : 2;
  const valves = (Object.keys(TP5_TRANSFER) as Tp5TransferValveId[]).filter((valve) => TP5_TRANSFER[valve].side === side);
  const position = state.xferSwitches[side];
  const failLit = indications.transfer[side].failLit;
  const set = (next: "AUTO" | "OPEN") => {
    if (next !== position) dispatch({ type: "setXferSwitch", side, position: next });
  };
  return (
    <div className={`tp5-xfer side${n}`}>
      {valves.map((valve) => {
        const light = indications.transferLights[valve];
        return (
          <FuelLight
            key={valve}
            lines={[`XFER ${TP5_TRANSFER[valve].label}`, "OPEN"]}
            color="blue"
            state={light}
            title={`Válvula de transferencia ${TP5_TRANSFER[valve].label}: ${LIGHT_TEXT[light]} (tenue: abierta; brillante: en tránsito o en desacuerdo con su comando; apagada: cerrada)`}
          />
        );
      })}
      <FuelLight
        lines={["XFER", "FAIL"]}
        color="amber"
        state={failLit}
        title={`XFER FAIL · ala ${n}: ${failLit ? "ENCENDIDA" : "apagada"}\n${TP5_ALERTS.xferFail.cause}\nEn tierra, despegue y aterrizaje no enciende MASTER CAUTION`}
      />
      <div className="tp5-xfer-switch" title={`XFER ${n}: ${position}. AUTO: abren los detectores con el interior en ${XFER_START_KG} kg y quedan abiertas hasta la próxima carga. OPEN: abre las dos válvulas (respaldo manual). Clic o rueda para cambiar`}>
        <span className="fp-label tp5-xfer-word">OPEN</span>
        <AircraftToggleSwitch
          position={position === "OPEN" ? "UP" : "DOWN"}
          onClick={() => set(position === "OPEN" ? "AUTO" : "OPEN")}
          onWheelStep={(direction) => set(direction < 0 ? "OPEN" : "AUTO")}
          size={30}
        />
        <span className="fp-label tp5-xfer-word">AUTO</span>
      </div>
    </div>
  );
}

/**
 * Panel FUEL del overhead para el sistema del TP5: válvulas de corte de los
 * motores, temperatura, filtros y crossfeed como el original, más la
 * transferencia de los tanques exteriores y las cuatro bombas de los
 * interiores.
 */
export function Tp5FuelPanel() {
  const { indications } = useFuelTp5();
  const filterTitle = (n: number, lit: boolean) =>
    `FILTER BYPASS · motor ${n}: ${lit ? "ENCENDIDA (filtro de combustible contaminado: bypass inminente)" : "apagada"}`;

  return (
    <section className="aircraft-panel fuel-panel" aria-label="Fuel control panel (TP5)">
      <EngineValveLights engine="eng1" />
      <div className="fuel-temp">
        <FuelTempGauge celsius={indications.fuelTempC} />
      </div>
      <EngineValveLights engine="eng2" />

      <div className="fuel-filter-row">
        <FuelLight lines={["FILTER", "BYPASS"]} color="amber" state={indications.engines.eng1.filterBypassLit} title={filterTitle(1, indications.engines.eng1.filterBypassLit)} />
        <FuelLight
          lines={["VALVE", "OPEN"]}
          color="blue"
          state={indications.crossfeedLight}
          title={`Crossfeed VALVE OPEN: ${LIGHT_TEXT[indications.crossfeedLight]} (tenue: abierta; brillante: en tránsito o en desacuerdo con el selector)`}
        />
        <FuelLight lines={["FILTER", "BYPASS"]} color="amber" state={indications.engines.eng2.filterBypassLit} title={filterTitle(2, indications.engines.eng2.filterBypassLit)} />
      </div>

      <div className="fuel-mimic">
        <svg className="fuel-mimic-lines" viewBox="0 0 300 310" aria-hidden="true">
          <MimicChannels
            paths={[
              // Alimentación a los motores, unida por el crossfeed
              "M22 0 V214",
              "M278 0 V214",
              "M22 38 H124",
              "M176 38 H278",
              // Bombas de los tanques interiores
              "M22 214 H112 V232",
              "M50 214 V232",
              "M278 214 H188 V232",
              "M250 214 V232",
            ]}
          />
          {/* Transferencia del exterior al interior: desde el borde del canal */}
          <g fill="none" stroke="#3f8f4f" strokeWidth="4">
            <path d="M26 96 H34 M274 96 H266" />
          </g>
        </svg>
        <span className="fp-label fuel-word cross">CROSS</span>
        <span className="fp-label fuel-word feed">FEED</span>
        <CrossfeedSelector />

        <span className="fp-label fuel-word tp5-xfer-title">OUTER TANK XFER</span>
        <TransferControls side="left" />
        <TransferControls side="right" />

        <PumpSwitch pump="p1b" />
        <PumpSwitch pump="p1a" />
        <PumpSwitch pump="p2a" />
        <PumpSwitch pump="p2b" />
        <span className="fp-label fuel-word aft1">1B</span>
        <span className="fp-label fuel-word fwd1">1A</span>
        <span className="fp-label fuel-word fwd2">2A</span>
        <span className="fp-label fuel-word aft2">2B</span>
        <span className="fp-label fuel-word main-off1">OFF</span>
        <span className="fp-label fuel-word main-on1">ON</span>
        <span className="fp-label fuel-word main-off2">OFF</span>
        <span className="fp-label fuel-word main-on2">ON</span>
        <span className="fp-label fuel-word main-title">
          FUEL
          <br />
          PUMPS
        </span>
        <span className="fp-label fuel-word num1">1</span>
        <span className="fp-label fuel-word num2">2</span>
      </div>

      <Screw className="s1" />
      <Screw className="s2" />
      <Screw className="s3" />
      <Screw className="s4" />
    </section>
  );
}
