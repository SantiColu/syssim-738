import { describe, expect, it } from "vitest";
import {
  ENGINE_FUEL_FLOW_KG_S,
  fuelSystemReducer,
  getFuelIndications,
  INITIAL_FUEL_SYSTEM,
  SUCTION_DEFUEL_FLOW_KG_S,
  TRANSFER_FLOW_PER_PUMP_KG_S,
  type FuelSystemAction,
  type FuelSystemState,
  type PumpId,
} from "./fuel-system";

// Comportamientos agregados en la revisión contra el FCOM 12 y el JCT-0151
const from = (state: FuelSystemState, ...actions: FuelSystemAction[]) => actions.reduce(fuelSystemReducer, state);
const run = (...actions: FuelSystemAction[]) => from(INITIAL_FUEL_SYSTEM, ...actions);
const allPumpsOff: FuelSystemAction[] = (["aft1", "fwd1", "ctrL", "ctrR", "fwd2", "aft2"] as PumpId[]).map((pump) => ({
  type: "setPumpSwitch",
  pump,
  on: false,
}));
const enginesOff: FuelSystemAction[] = [
  { type: "stopEngine", engine: "eng1" },
  { type: "stopEngine", engine: "eng2" },
  { type: "completeValveTravel", valve: "spar1" },
  { type: "completeValveTravel", valve: "spar2" },
];

describe("sistema de combustible original: revisión FCOM", () => {
  it("el consumo de los motores sigue la fase de vuelo", () => {
    const state = run({ type: "setFlightPhase", phase: "TAKEOFF" }, { type: "tick", seconds: 10 });
    const burn = ENGINE_FUEL_FLOW_KG_S.TAKEOFF * 10;
    expect(burn).toBeGreaterThan(10 * ENGINE_FUEL_FLOW_KG_S.GATE);
    expect(state.quantityKg.center).toBeCloseTo(INITIAL_FUEL_SYSTEM.quantityKg.center - 2 * burn, 6);
  });

  it("en ascenso la succión no alcanza (aire disuelto, FCOM 12.20.2); en crucero sí", () => {
    const climb = run({ type: "setFlightPhase", phase: "CLIMB" }, ...allPumpsOff);
    expect(climb.running.eng1).toBe(false);
    expect(getFuelIndications(climb).engines.eng1.fuelCut).toMatch(/aire disuelto/);
    const cruise = run({ type: "setFlightPhase", phase: "CRUISE" }, ...allPumpsOff);
    expect(cruise.running.eng1).toBe(true);
    expect(getFuelIndications(cruise).engines.eng1.feed.kind).toBe("suction");
  });

  it("el NGS funciona en vuelo y se apaga en tierra, con un motor parado, con humo, con el pack izquierdo sobrecalentado", () => {
    expect(getFuelIndications(INITIAL_FUEL_SYSTEM).ngs.operating).toBe(false);
    const cruise = run({ type: "setFlightPhase", phase: "CRUISE" });
    expect(getFuelIndications(cruise).ngs.operating).toBe(true);
    expect(getFuelIndications(from(cruise, { type: "setFlightPhase", phase: "TAXI_IN" })).ngs.operating).toBe(false);
    expect(getFuelIndications(from(cruise, { type: "stopEngine", engine: "eng2" })).ngs.operating).toBe(false);
    expect(getFuelIndications(from(cruise, { type: "setNgsInputs", inputs: { smokeDetected: true } })).ngs.operating).toBe(false);
    expect(getFuelIndications(from(cruise, { type: "setNgsInputs", inputs: { leftPackOverheat: true } })).ngs.operating).toBe(
      false,
    );
    expect(getFuelIndications(from(cruise, { type: "setNgsStatus", status: "inoperative" })).ngs.operating).toBe(false);
  });

  it("la fueling valve del central abierta apaga el NGS", () => {
    const state = run(
      { type: "setFlightPhase", phase: "LANDING" },
      { type: "setFuelTruck", connected: true },
      { type: "setFuelingDoor", open: true },
      { type: "setFuelingValveSwitch", tank: "center", open: true },
    );
    expect(getFuelIndications(state).ngs.operating).toBe(false);
  });

  it("descarga a presión al camión por la manual defueling valve", () => {
    const state = run(...enginesOff, { type: "setFuelTruck", connected: true }, { type: "setManualDefuelValve", open: true });
    expect(getFuelIndications(state).fueling.defuelFeed).toMatchObject({ kind: "pressure", tanks: ["center"] });
    const after = from(state, { type: "tick", seconds: 10 });
    // Sólo la bomba CTR R alimenta el manifold derecho
    expect(after.quantityKg.center).toBeCloseTo(INITIAL_FUEL_SYSTEM.quantityKg.center - TRANSFER_FLOW_PER_PUMP_KG_S * 10, 6);
  });

  it("descarga por succión: sólo los principales, y el tanque 1 únicamente junto con el 2 (crossfeed)", () => {
    const base = [...enginesOff, ...allPumpsOff, { type: "setFuelTruck", connected: true } as const, { type: "setManualDefuelValve", open: true } as const];
    const right = run(...base, { type: "tick", seconds: 10 });
    expect(right.quantityKg.tank2).toBeCloseTo(INITIAL_FUEL_SYSTEM.quantityKg.tank2 - SUCTION_DEFUEL_FLOW_KG_S * 10, 6);
    expect(right.quantityKg.tank1).toBe(INITIAL_FUEL_SYSTEM.quantityKg.tank1);
    expect(right.quantityKg.center).toBe(INITIAL_FUEL_SYSTEM.quantityKg.center);

    const both = run(
      ...base,
      { type: "setCrossfeed", open: true },
      { type: "completeValveTravel", valve: "crossfeed" },
      { type: "tick", seconds: 10 },
    );
    expect(getFuelIndications(both).fueling.defuelFeed).toMatchObject({ kind: "suction", tanks: ["tank1", "tank2"] });
    expect(both.quantityKg.tank1).toBeCloseTo(INITIAL_FUEL_SYSTEM.quantityKg.tank1 - (SUCTION_DEFUEL_FLOW_KG_S * 10) / 2, 6);
  });

  it("con una fueling valve abierta el camión carga, no descarga", () => {
    const state = run(
      { type: "setFuelTruck", connected: true },
      { type: "setManualDefuelValve", open: true },
      { type: "setFuelingDoor", open: true },
      { type: "setFuelingValveSwitch", tank: "center", open: true },
    );
    expect(getFuelIndications(state).fueling.defuelFeed.kind).toBe("none");
    expect(getFuelIndications(state).fueling.valveOpen.center).toBe(true);
  });
});
