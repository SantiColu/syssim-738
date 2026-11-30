import { describe, expect, it } from "vitest";
import {
  DUCT_OVERHEAT_SENSORS,
  INITIAL_DUCT_OVERHEAT,
  INITIAL_ZONE_TEMP_ANGLES,
  ZONE_TEMP_MIN_ANGLE,
  isTrimValveOpen,
  isZoneTempOff,
} from "./zone-temp";

describe("duct overheat", () => {
  it("has one sensor per zone temperature light", () => {
    expect(DUCT_OVERHEAT_SENSORS.map((s) => s.light)).toEqual(["CONT CAB", "FWD CAB", "AFT CAB"]);
    expect(Object.values(INITIAL_DUCT_OVERHEAT).every((tripped) => !tripped)).toBe(true);
  });

  it("closes the zone trim air valve while its duct is overheated", () => {
    expect(isTrimValveOpen(true, false)).toBe(true);
    expect(isTrimValveOpen(true, true)).toBe(false);
    expect(isTrimValveOpen(false, false)).toBe(false);
  });
});

describe("zone temperature selector", () => {
  it("starts out of OFF and reaches OFF at its CCW stop", () => {
    expect(Object.values(INITIAL_ZONE_TEMP_ANGLES).some(isZoneTempOff)).toBe(false);
    expect(isZoneTempOff(ZONE_TEMP_MIN_ANGLE)).toBe(true);
    expect(isZoneTempOff(-120)).toBe(false);
  });

  it("closes the zone trim air valve when set to OFF", () => {
    expect(isTrimValveOpen(true, false, true)).toBe(false);
    expect(isTrimValveOpen(true, false, false)).toBe(true);
  });
});
