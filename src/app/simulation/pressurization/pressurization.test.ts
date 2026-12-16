import { describe, expect, it } from "vitest";
import type { FlightPhase } from "../flight/flight-phase";
import {
  INITIAL_PRESSURIZATION_STATE,
  pressurizationIndications,
  pressurizationReducer,
  type PressurizationAction,
  type PressurizationDesign,
  type PressurizationState,
} from "./pressurization";

const TWO_PACKS = 1.0;
const act = (state: PressurizationState, ...actions: PressurizationAction[]) => actions.reduce(pressurizationReducer, state);
const fly = (state: PressurizationState, seconds: number, inflowKgS = TWO_PACKS) => {
  for (let t = 0; t < seconds; t++) state = act(state, { type: "tick", seconds: 1, realSeconds: 1, inflowKgS });
  return state;
};
const phase = (state: PressurizationState, p: FlightPhase) => act(state, { type: "setPhase", phase: p });
const ind = pressurizationIndications;

/** Despegue y ascenso hasta FL350, con FLT ALT 35000 y LAND ALT 0. */
function cruise(design: PressurizationDesign) {
  let s = act(INITIAL_PRESSURIZATION_STATE, { type: "setDesign", design });
  s = fly(phase(s, "TAKEOFF"), 45);
  s = fly(phase(s, "CLIMB"), 1300);
  return phase(s, "CRUISE");
}

describe("normal flight", () => {
  it("keeps the redesign cabin at 6 000 ft with 8.32 psi at FL350 (TP6 2.1)", () => {
    const i = ind(cruise("redesign"));
    expect(i.aircraftAltFt).toBe(35000);
    expect(i.cabinAltFt).toBeCloseTo(6000, -2);
    expect(i.diffPsi).toBeCloseTo(8.32, 1);
  });

  it("uses the 737 band of 7.80 psi between FL280 and FL370", () => {
    expect(ind(cruise("original")).diffPsi).toBeCloseTo(7.8, 1);
  });

  it("climbs the cabin within the 500 ft/min limit and lands it with 0.1 psi", () => {
    let s = cruise("redesign");
    let maxRate = 0;
    s = phase(s, "DESCENT");
    for (const [p, seconds] of [["DESCENT", 1300], ["APPROACH", 330]] as const) {
      s = phase(s, p);
      for (let t = 0; t < seconds; t++) {
        s = fly(s, 1);
        maxRate = Math.max(maxRate, Math.abs(ind(s).cabinRateFpm));
      }
    }
    expect(maxRate).toBeLessThan(500);
    expect(ind(s).diffPsi).toBeCloseTo(0.1, 1);
    s = fly(phase(phase(s, "LANDING"), "TAXI_IN"), 60);
    expect(ind(s).outflowPosition).toBe(1);
    expect(Math.abs(ind(s).diffPsi)).toBeLessThan(0.01);
  });

  it("alternates the controllers on each flight", () => {
    const s = phase(phase(cruise("redesign"), "DESCENT"), "LANDING");
    expect(s.primaryController).toBe(2);
  });

  it("lights nothing in a normal flight", () => {
    const i = ind(cruise("redesign"));
    expect(Object.values(i.cautions).some(Boolean)).toBe(false);
    expect(i.cabinAltitudeLight || i.passOxyLight || i.altnLight).toBe(false);
  });
});

describe("controller failures", () => {
  it("transfers to the other controller and lights AUTO FAIL and ALTN", () => {
    const s = fly(act(cruise("redesign"), { type: "setControllerFailed", controller: 1, failed: true }), 60);
    const i = ind(s);
    expect(i.controllerInControl).toBe(2);
    expect(i.cautions["auto-fail"]).toBe(true);
    expect(i.altnLight).toBe(true);
    expect(i.diffPsi).toBeCloseTo(8.32, 1);
    // ALTN seleccionado apaga AUTO FAIL
    expect(ind(act(s, { type: "setMode", mode: "ALTN" })).cautions["auto-fail"]).toBe(false);
  });

  it("leaves the valve where it was with both controllers failed", () => {
    const s = act(cruise("redesign"), { type: "setControllerFailed", controller: 1, failed: true }, { type: "setControllerFailed", controller: 2, failed: true });
    expect(ind(s).controllerInControl).toBeNull();
    expect(fly(s, 30).outflowPosition).toBe(s.outflowPosition);
  });
});

describe("overpressure in MAN (Ryanair EI-ENM)", () => {
  const closedInMan = (design: PressurizationDesign) => {
    let s = act(cruise(design), { type: "setMode", mode: "MAN" }, { type: "setOutflowSwitch", position: "CLOSE" });
    s = fly(s, 3);
    return fly(act(s, { type: "setOutflowSwitch", position: "OFF" }), 120);
  };

  it("relief valves hold the differential pressure just under 9.1 psi", () => {
    const i = ind(closedInMan("redesign"));
    expect(i.outflowPosition).toBe(0);
    expect(i.reliefOpening).toBeGreaterThan(0);
    expect(i.diffPsi).toBeGreaterThan(8.95);
    expect(i.diffPsi).toBeLessThan(9.1);
  });

  it("lights DIFF PRESS only in the redesign", () => {
    expect(ind(closedInMan("redesign")).cautions["diff-press"]).toBe(true);
    expect(Object.values(ind(closedInMan("original")).cautions).some(Boolean)).toBe(false);
  });
});

describe("loss of cabin pressure", () => {
  it("a small leak lights CABIN RATE in the redesign before CABIN ALTITUDE", () => {
    let s = act(cruise("redesign"), { type: "setLeak", leak: "small" });
    let rateAt: number | null = null;
    let altitudeAt: number | null = null;
    for (let t = 0; t < 600; t++) {
      s = fly(s, 1);
      if (rateAt === null && ind(s).cautions["cabin-rate"]) rateAt = t;
      if (altitudeAt === null && ind(s).cabinAltitudeLight) altitudeAt = t;
    }
    expect(rateAt).not.toBeNull();
    expect(altitudeAt).not.toBeNull();
    expect(rateAt!).toBeLessThan(altitudeAt!);
    expect(ind(s).aural).toBe("voice");
  });

  it("a large leak deploys the masks and the redesign closes the outflow", () => {
    const s = fly(act(cruise("redesign"), { type: "setLeak", leak: "large" }), 20);
    const i = ind(s);
    expect(i.cabinAltitudeLight).toBe(true);
    expect(i.passOxyLight).toBe(true);
    expect(i.outflowPosition).toBe(0);
    expect(i.outflowAutoClosing).toBe(true);
  });

  it("the original sounds the horn, silenced by ALT HORN CUTOUT while the light stays", () => {
    let s = fly(act(cruise("original"), { type: "setLeak", leak: "large" }), 10);
    expect(ind(s).aural).toBe("horn");
    s = act(s, { type: "silenceAural" });
    expect(ind(s).aural).toBeNull();
    expect(ind(s).cabinAltitudeLight).toBe(true);
  });

  it("the masks stay deployed until reset below 14 000 ft", () => {
    let s = fly(act(cruise("redesign"), { type: "setLeak", leak: "large" }), 20);
    s = act(s, { type: "resetMasks" });
    expect(ind(s).passOxyLight).toBe(true);
    s = fly(act(s, { type: "setLeak", leak: "none" }), 1);
    s = fly(phase(s, "DESCENT"), 1500);
    s = fly(phase(s, "APPROACH"), 300);
    expect(ind(s).passOxyLight).toBe(true);
    expect(ind(act(s, { type: "resetMasks" })).passOxyLight).toBe(false);
  });
});

describe("OFF SCHED DESCENT", () => {
  it("lights when descending before FLT ALT and returns the cabin to the takeoff field", () => {
    let s = act(INITIAL_PRESSURIZATION_STATE, { type: "setDesign", design: "redesign" }, { type: "setLandAlt", altFt: 5000 });
    s = fly(phase(s, "TAKEOFF"), 45);
    s = fly(phase(s, "CLIMB"), 600);
    s = fly(phase(s, "DESCENT"), 30);
    expect(ind(s).cautions["off-sched"]).toBe(true);
    s = fly(s, 900);
    s = fly(phase(s, "APPROACH"), 330);
    // Vuelve al aeropuerto de salida, no a LAND ALT
    expect(ind(s).cabinAltFt).toBeLessThan(500);
  });
});

describe("inhibition by flight phase (TP6)", () => {
  const failedOnTakeoffRoll = (design: PressurizationDesign) => {
    let s = act(INITIAL_PRESSURIZATION_STATE, { type: "setDesign", design });
    s = phase(s, "TAKEOFF");
    return fly(act(s, { type: "setControllerFailed", controller: 1, failed: true }), 10);
  };

  it("holds AUTO FAIL during the takeoff roll in the redesign, not in the original", () => {
    expect(ind(failedOnTakeoffRoll("redesign")).cautions["auto-fail"]).toBe(false);
    expect(ind(failedOnTakeoffRoll("redesign")).inhibitedCautions).toContain("auto-fail");
    expect(ind(failedOnTakeoffRoll("original")).cautions["auto-fail"]).toBe(true);
  });

  it("shows it once the airplane passes 1 500 ft", () => {
    let s = phase(failedOnTakeoffRoll("redesign"), "CLIMB");
    s = fly(s, 30);
    expect(ind(s).inhibition).toBe("takeoff");
    s = fly(s, 30);
    expect(ind(s).inhibition).toBeNull();
    expect(ind(s).cautions["auto-fail"]).toBe(true);
  });

  it("keeps a caution that cleared during the inhibition until MASTER CAUTION", () => {
    let s = act(failedOnTakeoffRoll("redesign"), { type: "setControllerFailed", controller: 1, failed: false });
    s = fly(phase(s, "CLIMB"), 60);
    expect(ind(s).cautions["auto-fail"]).toBe(true);
    expect(ind(act(s, { type: "acknowledgeLatched" })).cautions["auto-fail"]).toBe(false);
  });

  it("CABIN ALTITUDE cannot trigger in the takeoff window, even with a large leak (TP6 2.5)", () => {
    let s = act(INITIAL_PRESSURIZATION_STATE, { type: "setDesign", design: "redesign" });
    s = fly(phase(s, "TAKEOFF"), 45);
    s = act(phase(s, "CLIMB"), { type: "setLeak", leak: "large" });
    while (ind(s).inhibition === "takeoff") s = fly(s, 1);
    expect(ind(s).cabinAltFt).toBeLessThan(2000);
    expect(ind(s).cabinAltitudeLight).toBe(false);
  });
});

describe("MAN valve control", () => {
  it("moves the valve in real time whatever the time scale", () => {
    const s = act(INITIAL_PRESSURIZATION_STATE, { type: "setMode", mode: "MAN" }, { type: "setOutflowSwitch", position: "CLOSE" });
    const next = act(s, { type: "tick", seconds: 60, realSeconds: 1, inflowKgS: 0 });
    expect(next.outflowPosition).toBeCloseTo(0.8, 5);
  });
});
