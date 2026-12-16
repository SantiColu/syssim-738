import { describe, expect, it } from "vitest";
import {
  ENGINE_FUEL_FLOW_KG_S,
  fuelSystemTp5Reducer,
  fuelTp5Cautions,
  getFuelTp5Indications,
  INITIAL_FUEL_SYSTEM_TP5,
  PUMP_FLOW_KG_S,
  REFUEL_FLOW_KG_S,
  SUCTION_CEILING_FT,
  TP5_TANK_CAPACITY_KG,
  XFER_FLOW_PER_VALVE_KG_S,
  XFER_START_KG,
  type FuelSystemTp5Action,
  type FuelSystemTp5State,
  type Tp5MotorValveId,
  type Tp5PumpId,
} from "./fuel-system-tp5";

const from = (state: FuelSystemTp5State, ...actions: FuelSystemTp5Action[]) =>
  actions.reduce(fuelSystemTp5Reducer, state);
const run = (...actions: FuelSystemTp5Action[]) => from(INITIAL_FUEL_SYSTEM_TP5, ...actions);

const pumpsOff = (...pumps: Tp5PumpId[]): FuelSystemTp5Action[] =>
  pumps.map((pump) => ({ type: "setPumpSwitch", pump, on: false }));
const valveTravel = (...valves: Tp5MotorValveId[]): FuelSystemTp5Action[] =>
  valves.map((valve) => ({ type: "completeValveTravel", valve }));
const cruise: FuelSystemTp5Action = { type: "setFlightCondition", phase: "CRUISE", altitudeFt: 35_000 };
const ids = (state: FuelSystemTp5State) => fuelTp5Cautions(state).map(({ id }) => id);

describe("sistema de combustible del TP5 (alternativa B)", () => {
  it("arranca listo para rodar con el combustible de la misión", () => {
    const lights = getFuelTp5Indications(INITIAL_FUEL_SYSTEM_TP5);
    expect(lights.totalKg).toBeCloseTo(20_220, 6);
    expect(INITIAL_FUEL_SYSTEM_TP5.quantityKg.outer1).toBe(TP5_TANK_CAPACITY_KG.outer1);
    expect(Object.values(lights.pumps).some((pump) => pump.lowPressureLit)).toBe(false);
    expect(lights.engines.eng1.feed).toMatchObject({ kind: "pressure", pumps: ["p1a", "p1b"], tanks: ["inner1", "inner1"] });
    expect(lights.engines.eng2.feed).toMatchObject({ kind: "pressure", tanks: ["inner2", "inner2"] });
    expect(lights.transfer.left.commanded).toBe(false);
    expect(fuelTp5Cautions(INITIAL_FUEL_SYSTEM_TP5)).toEqual([]);
  });

  it("alimentación normal: cada motor consume de su interior, los exteriores no se tocan", () => {
    const state = run(cruise, { type: "tick", seconds: 100 });
    const burn = ENGINE_FUEL_FLOW_KG_S.CRUISE * 100;
    expect(state.quantityKg.inner1).toBeCloseTo(INITIAL_FUEL_SYSTEM_TP5.quantityKg.inner1 - burn, 6);
    expect(state.quantityKg.inner2).toBeCloseTo(INITIAL_FUEL_SYSTEM_TP5.quantityKg.inner2 - burn, 6);
    expect(state.quantityKg.outer1).toBe(TP5_TANK_CAPACITY_KG.outer1);
  });

  it("una bomba sola alimenta su motor; con una falla la LOW PRESSURE sólo enciende MASTER CAUTION con recall", () => {
    const state = run({ type: "setPumpFailed", pump: "p1a", failed: true });
    const lights = getFuelTp5Indications(state);
    expect(lights.pumps.p1a.lowPressureLit).toBe(true);
    expect(lights.engines.eng1.feed).toMatchObject({ kind: "pressure", pumps: ["p1b"] });
    expect(fuelTp5Cautions(state)).toEqual([{ id: "tp5-low-pressure-p1a", recallOnly: true }]);
  });

  it("succión: sin bombas el motor aspira de su interior por debajo del techo de succión", () => {
    const state = run(...pumpsOff("p1a", "p1b"));
    expect(getFuelTp5Indications(state).engines.eng1.feed).toMatchObject({ kind: "suction", tanks: ["inner1"] });
    expect(state.running.eng1).toBe(true);
    expect(ids(state)).toEqual(["tp5-low-pressure-left"]);
  });

  it("por encima del techo de succión el motor se apaga; el crossfeed lo salva", () => {
    expect(SUCTION_CEILING_FT).toBeLessThan(35_000);
    const flameout = run(cruise, ...pumpsOff("p1a", "p1b"));
    expect(flameout.running.eng1).toBe(false);
    expect(getFuelTp5Indications(flameout).engines.eng1.fuelCut).toMatch(/succión/);

    const crossfeed = run({ type: "setCrossfeed", open: true }, ...valveTravel("crossfeed"), cruise, ...pumpsOff("p1a", "p1b"));
    expect(crossfeed.running.eng1).toBe(true);
    expect(getFuelTp5Indications(crossfeed).engines.eng1.feed).toMatchObject({ kind: "pressure", tanks: ["inner2", "inner2"] });
  });

  it("crossfeed para corregir un desbalance: se apagan las bombas del lado liviano", () => {
    const heavyRight = run(
      { type: "setQuantity", tank: "inner1", kg: 5000 },
      { type: "setCrossfeed", open: true },
      ...valveTravel("crossfeed"),
      ...pumpsOff("p1a", "p1b"),
      { type: "tick", seconds: 10 },
    );
    const lights = getFuelTp5Indications(heavyRight);
    expect(lights.crossfeedLight).toBe("dim");
    expect(heavyRight.quantityKg.inner1).toBe(5000);
    expect(heavyRight.quantityKg.inner2).toBeCloseTo(
      INITIAL_FUEL_SYSTEM_TP5.quantityKg.inner2 - 2 * ENGINE_FUEL_FLOW_KG_S.GATE * 10,
      6,
    );
  });

  it("transferencia automática: los detectores abren las dos válvulas y quedan abiertas hasta la próxima carga", () => {
    const low = run({ type: "setQuantity", tank: "inner1", kg: XFER_START_KG - 1 });
    expect(low.xferLatched.left).toBe(true);
    expect(low.xferLatched.right).toBe(false);
    expect(getFuelTp5Indications(low).transferLights.xfer1a).toBe("bright"); // en tránsito

    const open = from(low, ...valveTravel("xfer1a", "xfer1b"), { type: "tick", seconds: 10 });
    const lights = getFuelTp5Indications(open);
    expect(lights.transferLights.xfer1a).toBe("dim");
    expect(lights.transfer.left.active).toBe(true);
    const moved = 2 * XFER_FLOW_PER_VALVE_KG_S * 10;
    expect(open.quantityKg.outer1).toBeCloseTo(TP5_TANK_CAPACITY_KG.outer1 - moved, 6);
    // El interior sube por encima del umbral y las válvulas siguen abiertas (enclavadas)
    const refilled = from(open, { type: "tick", seconds: 60 });
    expect(refilled.quantityKg.inner1).toBeGreaterThan(XFER_START_KG);
    expect(refilled.xferLatched.left).toBe(true);
    // Vacía el exterior
    const empty = from(refilled, { type: "tick", seconds: 600 });
    expect(empty.quantityKg.outer1).toBe(0);
    expect(getFuelTp5Indications(empty).transfer.left.active).toBe(false);
  });

  it("basta una válvula y un detector: con un detector fallado y una válvula trabada igual transfiere", () => {
    const state = run(
      { type: "setDetectorFailed", detector: "det1a", failed: true },
      { type: "setValveStuck", valve: "xfer1b", stuck: true },
      { type: "setQuantity", tank: "inner1", kg: 700 },
      ...valveTravel("xfer1a", "xfer1b"),
    );
    expect(state.valveOpen.xfer1a).toBe(true);
    expect(state.valveOpen.xfer1b).toBe(false);
    expect(getFuelTp5Indications(state).transferLights.xfer1b).toBe("bright");
    const after = from(state, { type: "tick", seconds: 10 });
    expect(after.quantityKg.outer1).toBeCloseTo(TP5_TANK_CAPACITY_KG.outer1 - XFER_FLOW_PER_VALVE_KG_S * 10, 6);
  });

  it("falla de la transferencia: XFER FAIL en vuelo; el switch OPEN la recupera", () => {
    const failed = run(
      { type: "setDetectorFailed", detector: "det1a", failed: true },
      { type: "setDetectorFailed", detector: "det1b", failed: true },
      { type: "setQuantity", tank: "inner1", kg: 550 },
    );
    expect(failed.xferLatched.left).toBe(false);
    // En tierra la alarma está inhibida (sólo la luz del panel)
    expect(getFuelTp5Indications(failed).transfer.left.failLit).toBe(true);
    expect(ids(failed)).not.toContain("tp5-xfer-fail-left");
    const inFlight = from(failed, cruise);
    expect(ids(inFlight)).toContain("tp5-xfer-fail-left");
    expect(getFuelTp5Indications(inFlight).xferFailAlert.left).toBe(true);

    const manual = from(inFlight, { type: "setXferSwitch", side: "left", position: "OPEN" }, ...valveTravel("xfer1a", "xfer1b"), {
      type: "tick",
      seconds: 60,
    });
    expect(manual.quantityKg.inner1).toBeGreaterThan(600);
    expect(ids(manual)).not.toContain("tp5-xfer-fail-left");
  });

  it("carga en tierra: llena los cuatro tanques y desenclava la transferencia", () => {
    const latched = run(
      { type: "setQuantity", tank: "inner1", kg: 500 },
      { type: "setQuantity", tank: "outer1", kg: 0 },
    );
    expect(latched.xferLatched.left).toBe(true);
    const fueling = from(
      latched,
      { type: "setFuelTruck", connected: true },
      { type: "setFuelingDoor", open: true },
      { type: "setFuelingValveSwitch", tank: "inner1", open: true },
      { type: "setFuelingValveSwitch", tank: "outer1", open: true },
    );
    expect(fueling.xferLatched.left).toBe(false);
    const after = from(fueling, { type: "tick", seconds: 10 });
    expect(after.quantityKg.outer1).toBeCloseTo((REFUEL_FLOW_KG_S * 10) / 2, 6);
    // El corte por nivel alto cierra la válvula del tanque lleno
    const full = from(after, { type: "tick", seconds: 600 });
    expect(full.quantityKg.outer1).toBe(TP5_TANK_CAPACITY_KG.outer1);
    expect(getFuelTp5Indications(full).fueling.valveOpen.outer1).toBe(false);
  });

  it("descarga en tierra: con la válvula manual y las bombas, el combustible sale al camión", () => {
    const state = run(
      { type: "stopEngine", engine: "eng1" },
      { type: "stopEngine", engine: "eng2" },
      ...valveTravel("spar1", "spar2"),
      { type: "setFuelTruck", connected: true },
      { type: "setManualDefuelValve", open: true },
    );
    expect(getFuelTp5Indications(state).fueling.defuelingToTruck).toBe(true);
    const after = from(state, { type: "tick", seconds: 10 });
    expect(after.quantityKg.inner2).toBeCloseTo(INITIAL_FUEL_SYSTEM_TP5.quantityKg.inner2 - 2 * PUMP_FLOW_KG_S * 10, 6);
    expect(after.quantityKg.inner1).toBe(INITIAL_FUEL_SYSTEM_TP5.quantityKg.inner1);
  });

  it("transferencia en tierra: las bombas del lado derecho llenan otro tanque por la válvula de descarga", () => {
    const state = run(
      { type: "setQuantity", tank: "outer1", kg: 1000 },
      { type: "setManualDefuelValve", open: true },
      { type: "setFuelingDoor", open: true },
      { type: "setFuelingValveSwitch", tank: "outer1", open: true },
      { type: "tick", seconds: 10 },
    );
    expect(state.quantityKg.outer1).toBeCloseTo(1000 + 2 * PUMP_FLOW_KG_S * 10, 6);
  });

  it("transferencia en tierra a un tanque que también alimenta (crossfeed abierto): pasa la parte del otro lado", () => {
    const state = run(
      { type: "stopEngine", engine: "eng1" },
      { type: "stopEngine", engine: "eng2" },
      { type: "setQuantity", tank: "inner1", kg: 5000 },
      { type: "setCrossfeed", open: true },
      ...valveTravel("crossfeed", "spar1", "spar2"),
      { type: "setManualDefuelValve", open: true },
      { type: "setFuelingDoor", open: true },
      { type: "setFuelingValveSwitch", tank: "inner1", open: true },
    );
    expect(getFuelTp5Indications(state).fueling.valveOpen.inner1).toBe(true);
    const after = from(state, { type: "tick", seconds: 10 });
    const moved = (4 * PUMP_FLOW_KG_S * 10) / 2;
    expect(after.quantityKg.inner1).toBeCloseTo(5000 + moved, 6);
    expect(after.quantityKg.inner2).toBeCloseTo(INITIAL_FUEL_SYSTEM_TP5.quantityKg.inner2 - moved, 6);
  });

  it("dejar el panel con una válvula en OPEN no cierra la puerta: la carga sigue", () => {
    const fueling = run(
      { type: "setFuelTruck", connected: true },
      { type: "setFuelingDoor", open: true },
      { type: "setFuelingValveSwitch", tank: "outer2", open: true },
      { type: "setQuantity", tank: "outer2", kg: 0 },
      { type: "leaveFuelingPanel" },
    );
    expect(fueling.fuelingDoorOpen).toBe(true);
    expect(getFuelTp5Indications(fueling).fueling.valveOpen.outer2).toBe(true);
    const after = from(fueling, { type: "tick", seconds: 10 });
    expect(after.quantityKg.outer2).toBeCloseTo(REFUEL_FLOW_KG_S * 10, 6);
    const done = from(
      after,
      { type: "setFuelingValveSwitch", tank: "outer2", open: false },
      { type: "leaveFuelingPanel" },
    );
    expect(done.fuelingDoorOpen).toBe(false);
  });

  it("APU: sale del colector izquierdo y arranca por succión sin bombas", () => {
    const state = run(...pumpsOff("p1a", "p1b", "p2a", "p2b"), { type: "startApu" });
    expect(state.running.apu).toBe(true);
    expect(getFuelTp5Indications(state).apu.feed).toMatchObject({ kind: "suction", tanks: ["inner1"] });
  });

  it("fire switch: corta el motor", () => {
    const fire = {
      ...INITIAL_FUEL_SYSTEM_TP5.fire,
      engineFireSwitch: { eng1: true, eng2: false },
    };
    const state = run({ type: "syncFire", fire });
    expect(state.running.eng1).toBe(false);
    expect(getFuelTp5Indications(state).engines.eng1.sparValveLight).toBe("bright");
  });

  it("LOW e IMBAL en el display; IMBAL se inhibe en el despegue", () => {
    const imbal = run({ type: "setQuantity", tank: "inner1", kg: 7000 });
    expect(getFuelTp5Indications(imbal).imbalAlert).toBe("left");
    const takeoff = from(imbal, { type: "setFlightCondition", phase: "TAKEOFF", altitudeFt: 0 });
    expect(getFuelTp5Indications(takeoff).imbalAlert).toBeNull();

    const low = run(
      { type: "setDetectorFailed", detector: "det2a", failed: true },
      { type: "setDetectorFailed", detector: "det2b", failed: true },
      { type: "setQuantity", tank: "inner2", kg: 400 },
    );
    const lights = getFuelTp5Indications(low);
    expect(lights.lowAlert.right).toBe(true);
    expect(lights.imbalAlert).toBeNull(); // LOW inhibe IMBAL
  });

  it("el despegue inhibe MASTER CAUTION de las LOW PRESSURE", () => {
    const state = run(...pumpsOff("p2a", "p2b"));
    expect(ids(state)).toEqual(["tp5-low-pressure-right"]);
    const takeoff = from(state, { type: "setFlightCondition", phase: "TAKEOFF", altitudeFt: 0 });
    expect(ids(takeoff)).toEqual([]);
    expect(getFuelTp5Indications(takeoff).pumps.p2a.lowPressureLit).toBe(true);
  });
});
