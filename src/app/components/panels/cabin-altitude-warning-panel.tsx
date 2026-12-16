"use client";

import { usePressurization } from "../../simulation/pressurization/pressurization-context";
import { Placard } from "./panel-parts";

/**
 * TAKEOFF CONFIG and CABIN ALTITUDE warning lights in front of each pilot
 * (FCOM 15.20, after Helios). CABIN ALTITUDE illuminates with the cabin above
 * 10 000 ft and stays on until it descends below; ALT HORN CUTOUT only silences
 * the aural warning. TAKEOFF CONFIG is not modelled.
 */
export function CabinAltitudeWarningPanel() {
  const { indications } = usePressurization();
  return (
    <section className="aircraft-panel cabin-altitude-warning-panel" aria-label="Takeoff configuration and cabin altitude warning lights">
      <Placard color="red" lit={false}>
        TAKEOFF
        <br />
        CONFIG
      </Placard>
      <Placard color="red" lit={indications.cabinAltitudeLight}>
        CABIN
        <br />
        ALTITUDE
      </Placard>
    </section>
  );
}
