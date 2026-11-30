"use client";

import { createContext, useContext, useState } from "react";

export type SystemTab = "pneumatic" | "ecs" | "fire" | "fuel" | "press";

export const SYSTEM_TABS: { id: SystemTab; label: string }[] = [
  { id: "pneumatic", label: "PNEUMATIC" },
  { id: "ecs", label: "ECS" },
  { id: "fire", label: "FIRE" },
  { id: "fuel", label: "FUEL" },
  { id: "press", label: "PRESS" },
];

type SystemTabContextValue = {
  isActive: (tab: SystemTab) => boolean;
  /** Tabs work as layers; all of them can be off (only the airplane is drawn). */
  toggleTab: (tab: SystemTab) => void;
};

const SystemTabContext = createContext<SystemTabContextValue | null>(null);

/** Which systems the plan view draws; the simulation always runs complete. */
export function SystemTabProvider({ children }: { children: React.ReactNode }) {
  const [activeTabs, setActiveTabs] = useState<ReadonlySet<SystemTab>>(
    () => new Set<SystemTab>(["pneumatic"]),
  );

  const toggleTab = (tab: SystemTab) =>
    setActiveTabs((current) => {
      const next = new Set(current);
      if (next.has(tab)) next.delete(tab);
      else next.add(tab);
      return next;
    });

  return (
    <SystemTabContext.Provider value={{ isActive: (tab) => activeTabs.has(tab), toggleTab }}>
      {children}
    </SystemTabContext.Provider>
  );
}

const fallbackValue: SystemTabContextValue = {
  isActive: (tab) => tab === "pneumatic",
  toggleTab: () => {},
};

export function useSystemTab(): SystemTabContextValue {
  return useContext(SystemTabContext) ?? fallbackValue;
}
