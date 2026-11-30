import { describe, expect, it } from "vitest";
import { packFlow, type PackFlowInputs } from "./pack-flow";

// Ambos packs en AUTO, en crucero con flaps arriba y bleed de motores
const CRUISE: PackFlowInputs = {
  switchPosition: "AUTO",
  valveOpen: true,
  otherPackOperating: true,
  onGround: false,
  flapsExtended: false,
  apuOnlyBleed: false,
};

describe("pack flow (FCOM 2.31.2)", () => {
  it("is off with the pack valve closed", () => {
    expect(packFlow({ ...CRUISE, valveOpen: false })).toBe("OFF");
    expect(packFlow({ ...CRUISE, switchPosition: "OFF" })).toBe("OFF");
  });

  it("regulates to normal flow in AUTO with both packs operating", () => {
    expect(packFlow(CRUISE)).toBe("NORMAL");
  });

  it("regulates to high flow with the PACK switch in HIGH", () => {
    expect(packFlow({ ...CRUISE, switchPosition: "HIGH" })).toBe("HIGH");
    expect(packFlow({ ...CRUISE, switchPosition: "HIGH", onGround: true })).toBe("HIGH");
  });

  it("switches to high flow in flight with flaps up when the other pack is not operating", () => {
    expect(packFlow({ ...CRUISE, otherPackOperating: false })).toBe("HIGH");
  });

  it("inhibits that switching on the ground or with flaps extended", () => {
    expect(packFlow({ ...CRUISE, otherPackOperating: false, onGround: true })).toBe("NORMAL");
    expect(packFlow({ ...CRUISE, otherPackOperating: false, flapsExtended: true })).toBe("NORMAL");
  });

  it("switches to high flow from the APU alone regardless of flaps, air/ground or packs", () => {
    expect(packFlow({ ...CRUISE, apuOnlyBleed: true, onGround: true, flapsExtended: true })).toBe("HIGH");
  });
});
