import { describe, expect, it } from "vitest";
import { computeLinkFlows, computeLinkOrder } from "./link-flow";
import { MAIN_PNEUMATIC_SYSTEM, PNEUMATIC_NODE } from "./main-network";
import {
  computeRuntimeState,
  INITIAL_BLEED_TRIP_SENSORS,
  INITIAL_MANUAL_VALVES,
  INITIAL_SOURCES,
  INITIAL_SWITCHES,
  type PneumaticSourcesState,
  type PneumaticSwitchesState,
} from "./runtime-state";
import { solvePneumaticNetwork } from "./solve-network";
import type { PneumaticNetwork, PneumaticRuntimeState } from "./types";

const N = PNEUMATIC_NODE;
const { network } = MAIN_PNEUMATIC_SYSTEM;

function flows(switches?: Partial<PneumaticSwitchesState>, sources?: Partial<PneumaticSourcesState>) {
  const runtime = computeRuntimeState(
    { ...INITIAL_SWITCHES, ...switches },
    { ...INITIAL_SOURCES, ...sources },
    INITIAL_MANUAL_VALVES,
    INITIAL_BLEED_TRIP_SENSORS,
  );
  return computeLinkFlows(network, runtime, solvePneumaticNetwork(network, runtime));
}

/** Links que llegan a un nodo. */
const linksAt = (id: string) => network.links.filter((link) => link.from === id || link.to === id);

/** Sentido del caudal visto desde un nodo: entra, sale o no hay. */
function flowAt(result: Record<string, string>, nodeId: string) {
  return linksAt(nodeId).map((link) => {
    const flow = result[link.id];
    if (!flow) return "none";
    const towardTo = flow === "forward";
    return (link.to === nodeId) === towardTo ? "in" : "out";
  });
}

describe("pneumatic link flow", () => {
  it("flows into both packs from the engines", () => {
    const result = flows();
    expect(flowAt(result, N.lPack)).toContain("in");
    expect(flowAt(result, N.rPack)).toContain("in");
  });

  it("has no flow anywhere with the engines off", () => {
    expect(flows(undefined, { eng1Running: false, eng2Running: false })).toEqual({});
  });

  it("stops at a closed pack valve: the pressurized stub has no flow", () => {
    const result = flows({ lPack: "OFF" });
    expect(flowAt(result, N.lPack).every((f) => f === "none")).toBe(true);
    expect(flowAt(result, N.lPackValve).every((f) => f === "none")).toBe(true);
    expect(flowAt(result, N.rPack)).toContain("in");
  });

  it("flows to the wing only with wing anti-ice on", () => {
    expect(flowAt(flows(), N.lWing).every((f) => f === "none")).toBe(true);
    expect(flowAt(flows({ wingAntiIce: true }), N.lWing)).toContain("in");
  });

  it("orients a link from its source even when drawn the other way", () => {
    // Fuente → junction → sink, con el segundo link dibujado al revés
    const tiny: PneumaticNetwork = {
      nodes: [
        { id: "src", kind: "source", sourceKind: "apu", label: "SRC" },
        { id: "j", kind: "junction" },
        { id: "sink", kind: "sink", label: "SINK" },
        { id: "dead", kind: "sink", label: "DEAD" },
        { id: "v", kind: "accessory", accessory: { kind: "on-off", normallyOpen: true } },
      ],
      links: [
        { id: "a", from: "src", to: "j" },
        { id: "b", from: "sink", to: "j" },
        { id: "c", from: "j", to: "v" },
        { id: "d", from: "v", to: "dead" },
      ],
      mixingZones: [],
    };
    const runtime: PneumaticRuntimeState = {
      sources: { src: { enabled: true, pressurePsi: 30, temperatureC: 100 } },
      accessories: { v: { open: false } },
    };
    const result = computeLinkFlows(tiny, runtime, solvePneumaticNetwork(tiny, runtime));
    expect(result).toEqual({ a: "forward", b: "reverse" });
  });
});

describe("pneumatic link order", () => {
  it("reaches the packs after the engine bleed ducts, measured along the route", () => {
    const runtime = computeRuntimeState(INITIAL_SWITCHES, INITIAL_SOURCES, INITIAL_MANUAL_VALVES, INITIAL_BLEED_TRIP_SENSORS);
    const order = computeLinkOrder(network, runtime, solvePneumaticNetwork(network, runtime), () => 1);
    const packLink = linksAt(N.lPack)[0];
    const bleedLink = linksAt(N.eng1BleedValve)[0];
    expect(order[packLink.id].arrival).toBeGreaterThan(order[bleedLink.id].arrival);
    // Todos los links activos tienen orden; los inactivos no
    expect(Object.keys(order).length).toBeGreaterThan(Object.keys(flows()).length);
  });
});
