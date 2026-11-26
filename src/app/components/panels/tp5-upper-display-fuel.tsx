"use client";

import { useFuelTp5 } from "../../simulation/fuel-tp5/fuel-tp5-context";
import {
  TP5_ALERTS,
  TP5_TANK_INFO,
  TP5_TANKS,
  type FeedSide,
  type Tp5TankId,
} from "../../simulation/fuel-tp5/fuel-system-tp5";
import { flightPhaseInfo } from "../../simulation/flight/flight-phase";

const tonnes = (kg: number) => (Math.max(0, kg) / 1000).toFixed(2);

/**
 * Display de cantidad del TP5: los cuatro tanques y TOTAL, con los mensajes
 * ámbar LOW (interiores), XFER FAIL (exteriores) e IMBAL (el ala más
 * liviana), ya inhibidos según la fase de vuelo.
 */
export function Tp5UpperDisplayFuel() {
  const { state, indications } = useFuelTp5();
  const { quantityKg, totalKg, lowAlert, imbalAlert, xferFailAlert } = indications;

  const alertText = (tank: Tp5TankId): string | null => {
    const { side, kind } = TP5_TANK_INFO[tank];
    if (kind === "outer") return xferFailAlert[side] ? "XFER" : null;
    if (lowAlert[side]) return "LOW";
    return imbalAlert === side ? "IMBAL" : null;
  };
  const describe = (tank: Tp5TankId) =>
    `${TP5_TANK_INFO[tank].label}: ${Math.round(quantityKg[tank])} kg${alertText(tank) ? ` · ${alertText(tank)}` : ""}`;
  const inhibited = (Object.keys(TP5_ALERTS) as (keyof typeof TP5_ALERTS)[])
    .filter((alert) => TP5_ALERTS[alert].inhibitedIn.includes(state.flightPhase))
    .map((alert) => TP5_ALERTS[alert].name);
  const sideTitle = (side: FeedSide) => (side === "left" ? "ala 1" : "ala 2");

  return (
    <section className="upper-du" aria-label="Upper display unit, fuel quantity (TP5)">
      <div
        className="du-fuel tp5"
        role="status"
        title={`Cantidad de combustible utilizable (TP5)
${TP5_TANKS.map(describe).join("\n")}
${TP5_ALERTS.low.name}: ${TP5_ALERTS.low.cause}
${TP5_ALERTS.imbal.name}: ${TP5_ALERTS.imbal.cause}
${TP5_ALERTS.xferFail.name}: ${TP5_ALERTS.xferFail.cause}
Fase: ${flightPhaseInfo(state.flightPhase).label}${inhibited.length ? ` · inhibidas: ${inhibited.join(", ")}` : ""}${
          imbalAlert ? `\nIMBAL: ${sideTitle(imbalAlert)} más liviana` : ""
        }`}
      >
        <span className="du-fuel-title">FUEL QTY-KGS X 1000</span>
        <div className="du-fuel-tanks">
          {TP5_TANKS.map((tank) => {
            const text = alertText(tank);
            return (
              <div key={tank} className={`du-fuel-tank${text ? " amber" : ""}`}>
                <span className="du-fuel-value">{tonnes(quantityKg[tank])}</span>
                <span className="du-fuel-alert">{text ?? ""}</span>
                <span className="du-fuel-name">{TP5_TANK_INFO[tank].kind === "inner" ? "IN" : "OUT"}</span>
              </div>
            );
          })}
        </div>
        <div className="du-fuel-total">
          <span className="du-fuel-total-label">TOTAL</span>
          <span className="du-fuel-total-value">{(Math.max(0, totalKg) / 1000).toFixed(1)}</span>
        </div>
      </div>
    </section>
  );
}
