"use client";

import { usePressurization } from "../../simulation/pressurization/pressurization-context";
import { Placard, Screw } from "./panel-parts";

/**
 * Passenger oxygen on the aft overhead panel (FCOM 1.30): PASS OXY ON
 * illuminates when the cabin pressure switch deploys the masks (14 000 ft) and
 * stays on until the system is reset (AIRCRAFT STATE).
 */
export function OxygenPanel() {
  const { indications } = usePressurization();
  return (
    <section className="aircraft-panel oxygen-panel" aria-label="Passenger oxygen panel">
      <span className="oxygen-title">OXYGEN</span>
      <Placard lit={indications.passOxyLight}>
        PASS
        <br />
        OXY ON
      </Placard>
      <span className="oxygen-label">PASSENGER</span>
      <Screw className="s1" />
      <Screw className="s2" />
      <Screw className="s3" />
      <Screw className="s4" />
    </section>
  );
}
