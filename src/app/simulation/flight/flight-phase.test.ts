import { describe, expect, it } from "vitest";
import {
  FLIGHT_PHASES,
  CRUISE_ALTITUDE_FT,
  flightPhaseInfo,
  nearestFlightPhase,
  profileAltitude,
  profileAltitudeFt,
  stepFlightPhase,
} from "./flight-phase";

describe("flight phases", () => {
  it("are ordered along the profile", () => {
    const stations = FLIGHT_PHASES.map((info) => info.station);
    expect(stations).toEqual([...stations].sort((a, b) => a - b));
  });

  it("are on the ground exactly where the profile is at ground level", () => {
    for (const info of FLIGHT_PHASES) {
      expect(profileAltitude(info.station) === 0, info.id).toBe(info.onGround);
    }
  });

  it("step forward and back, stopping at the ends", () => {
    expect(stepFlightPhase("GATE", -1)).toBe("GATE");
    expect(stepFlightPhase("GATE", 1)).toBe("TAXI_OUT");
    expect(stepFlightPhase("CRUISE", -1)).toBe("CLIMB");
    expect(stepFlightPhase("TAXI_IN", 1)).toBe("TAXI_IN");
  });

  it("pick the nearest station", () => {
    expect(nearestFlightPhase(0)).toBe("GATE");
    expect(nearestFlightPhase(0.47)).toBe("CRUISE");
    expect(nearestFlightPhase(1)).toBe("TAXI_IN");
  });

  it("keep the flaps out for takeoff and approach only in flight", () => {
    expect(flightPhaseInfo("CLIMB").flapsExtended).toBe(false);
    expect(flightPhaseInfo("CRUISE").flapsExtended).toBe(false);
    expect(flightPhaseInfo("APPROACH").flapsExtended).toBe(true);
  });
});

describe("flight profile", () => {
  it("cruises at cruise altitude", () => {
    expect(profileAltitudeFt(flightPhaseInfo("CRUISE").station)).toBe(CRUISE_ALTITUDE_FT);
  });

  it("never leaves the 0..1 band", () => {
    for (let x = 0; x <= 1; x += 0.005) {
      const alt = profileAltitude(x);
      expect(alt).toBeGreaterThanOrEqual(0);
      expect(alt).toBeLessThanOrEqual(1);
    }
  });

  it("climbs and descends monotonically", () => {
    let previous = 0;
    for (let x = 0.21; x <= 0.4; x += 0.005) {
      const alt = profileAltitude(x);
      expect(alt).toBeGreaterThanOrEqual(previous - 1e-9);
      previous = alt;
    }
    previous = 1;
    for (let x = 0.6; x <= 0.85; x += 0.005) {
      const alt = profileAltitude(x);
      expect(alt).toBeLessThanOrEqual(previous + 1e-9);
      previous = alt;
    }
  });
});
