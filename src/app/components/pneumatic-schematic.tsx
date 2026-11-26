"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { PointerEvent as ReactPointerEvent } from "react";
import { MAIN_PNEUMATIC_SYSTEM, PNEUMATIC_NODE } from "../simulation/pneumatic/main-network";
import { usePneumatic } from "../simulation/pneumatic/pneumatic-context";
import type {
  PneumaticColorMode,
  ValveKind,
} from "../simulation/pneumatic/types";
import {
  colorScaleGradient,
  PRESSURE_COLOR_STOPS,
  TEMPERATURE_COLOR_STOPS,
} from "../simulation/pneumatic/types";
import {
  PneumaticAccessoryLegendIcon,
  PneumaticNetworkLayer,
  PneumaticSourceLegendIcon,
} from "./pneumatic-network-layer";
import { OverheatSensorsLayer } from "./overheat-sensors-layer";
import { OverheadDuctLayer, PackMockupLayer, RamDoorsLayer } from "./pack-mockup-layer";
import { FlightDeckWindowsLayer } from "./flight-deck-windows-layer";
import { WindshieldWipersLayer } from "./windshield-wipers-layer";
import { AirDataProbesLayer } from "./air-data-probes-layer";
import { useSystemTab } from "./system-tab-context";
import { LowerLobeLayer } from "./lower-lobe-layer";
import {
  ApuGroundPanelPopover,
  FIRE_LEGEND,
  FireLegendIcon,
  FireProtectionLayer,
  FireProtectionUnderLayer,
} from "./fire-protection-layer";
import {
  FUEL_LEGEND,
  FuelingPanelPopover,
  FuelLegendIcon,
  FuelSystemLayer,
  FuelSystemUnderLayer,
  NgsIndicatorPopover,
} from "./fuel-system-layer";
import {
  FUEL_TP5_LEGEND,
  FuelTp5Layer,
  FuelTp5LegendIcon,
  FuelTp5UnderLayer,
  Tp5FuelingPanelPopover,
} from "./fuel-tp5-layer";
import { useAircraftVariant } from "../simulation/aircraft/aircraft-variant";

const ARTBOARD_WIDTH = 760;
const ARTBOARD_HEIGHT = 580;
const MIN_ZOOM = 1;
const MAX_ZOOM = 6;
const BUTTON_ZOOM_STEP = 0.5;
const WHEEL_ZOOM_STEP = 0.25;
const COLOR_SCALE_VALUES: Record<PneumaticColorMode, number[]> = {
  temperature: [0, 50, 100, 200, 300, 400],
  pressure: [0, 10, 20, 30, 40, 50],
};
const COLOR_SCALE_GRADIENTS: Record<PneumaticColorMode, string> = {
  temperature: colorScaleGradient(TEMPERATURE_COLOR_STOPS),
  pressure: colorScaleGradient(PRESSURE_COLOR_STOPS),
};
// With the ECS layer on, the packs it draws replace the network "Pack" blocks.
const ECS_PACK_NODES: ReadonlySet<string> = new Set([
  PNEUMATIC_NODE.lPack,
  PNEUMATIC_NODE.rPack,
]);
// With the FUEL layer on, its NGS module replaces the network "NGS" block. The
// ECS packs fill the left pack bay: with that layer on the NGS branch goes too.
const FUEL_NGS_NODES: ReadonlySet<string> = new Set([PNEUMATIC_NODE.nitrogenGeneration]);
const ECS_NGS_NODES: ReadonlySet<string> = new Set([
  PNEUMATIC_NODE.nitrogenGeneration,
  PNEUMATIC_NODE.ngsShutoffValve,
]);
const MAIN_ACCESSORY_LEGEND: { kind: ValveKind; label: string }[] = [
  { kind: "on-off", label: "SHUTOFF" },
  { kind: "check-valve", label: "CHECK" },
  { kind: "modulating", label: "MODULATING" },
  { kind: "solenoid", label: "SOLENOID" },
  { kind: "precooler", label: "PRECOOLER" },
  { kind: "starter-turbine", label: "AIR STARTER" },
];

type ViewState = {
  scale: number;
  x: number;
  y: number;
};

type DragState = {
  pointerId: number;
  originX: number;
  originY: number;
  viewX: number;
  viewY: number;
};

const INITIAL_VIEW: ViewState = { scale: 1, x: 0, y: 0 };

function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value));
}

function constrainView(view: ViewState): ViewState {
  return {
    scale: view.scale,
    x: clamp(view.x, ARTBOARD_WIDTH * (1 - view.scale), 0),
    y: clamp(view.y, ARTBOARD_HEIGHT * (1 - view.scale), 0),
  };
}

function getSvgPoint(svg: SVGSVGElement, clientX: number, clientY: number) {
  const point = svg.createSVGPoint();
  point.x = clientX;
  point.y = clientY;
  const matrix = svg.getScreenCTM();

  if (!matrix) return { x: ARTBOARD_WIDTH / 2, y: ARTBOARD_HEIGHT / 2 };

  const transformed = point.matrixTransform(matrix.inverse());
  return { x: transformed.x, y: transformed.y };
}

export function PneumaticSchematic() {
  const [view, setView] = useState<ViewState>(INITIAL_VIEW);
  const viewRef = useRef(view);

  useEffect(() => {
    viewRef.current = view;
  }, [view]);
  const [isDragging, setIsDragging] = useState(false);
  const [colorMode, setColorMode] = useState<PneumaticColorMode>("temperature");
  const { solution, runtimeState } = usePneumatic();
  const { isActive } = useSystemTab();
  const showPneumatic = isActive("pneumatic");
  const showEcs = isActive("ecs");
  const showFire = isActive("fire");
  const showFuel = isActive("fuel");
  // The FUEL layer draws the fuel system of the airplane being shown
  const { variant } = useAircraftVariant();
  const tp5 = variant === "tp5";
  const showAirLegend = showPneumatic || showEcs;
  const hiddenNetworkNodes = useMemo(
    () =>
      new Set([
        ...(showEcs ? [...ECS_PACK_NODES, ...ECS_NGS_NODES] : []),
        ...(showFuel ? FUEL_NGS_NODES : []),
      ]),
    [showEcs, showFuel],
  );
  // Panels opened from hatches in the plan view, one at a time
  const [openPanel, setOpenPanel] = useState<"apu-ground" | "fueling" | "ngs" | null>(null);
  const openApuGroundPanel = useCallback(() => setOpenPanel("apu-ground"), []);
  const openFuelingPanel = useCallback(() => setOpenPanel("fueling"), []);
  const openNgsIndicator = useCallback(() => setOpenPanel("ngs"), []);
  const closePanel = useCallback(() => setOpenPanel(null), []);
  const mainSvgRef = useRef<SVGSVGElement>(null);
  const dragRef = useRef<DragState | null>(null);
  const minimapPointerRef = useRef<number | null>(null);
  const activePointersRef = useRef<Map<number, { clientX: number; clientY: number }>>(
    new Map(),
  );
  const pinchRef = useRef<{
    initialDistance: number;
    initialScale: number;
    artboardPoint: { x: number; y: number };
  } | null>(null);

  const changeZoom = useCallback(
    (amount: number, anchor?: { x: number; y: number }) => {
      setView((current) => {
        const scale = clamp(current.scale + amount, MIN_ZOOM, MAX_ZOOM);
        if (scale === current.scale) return current;

        const zoomAnchor = anchor ?? {
          x: ARTBOARD_WIDTH / 2,
          y: ARTBOARD_HEIGHT / 2,
        };
        const ratio = scale / current.scale;

        return constrainView({
          scale,
          x: zoomAnchor.x - (zoomAnchor.x - current.x) * ratio,
          y: zoomAnchor.y - (zoomAnchor.y - current.y) * ratio,
        });
      });
    },
    [],
  );

  useEffect(() => {
    const svg = mainSvgRef.current;
    if (!svg) return;

    const handleWheel = (event: WheelEvent) => {
      event.preventDefault();
      const anchor = getSvgPoint(svg, event.clientX, event.clientY);
      changeZoom(event.deltaY < 0 ? WHEEL_ZOOM_STEP : -WHEEL_ZOOM_STEP, anchor);
    };

    svg.addEventListener("wheel", handleWheel, { passive: false });
    return () => svg.removeEventListener("wheel", handleWheel);
  }, [changeZoom]);

  const handlePointerDown = (event: ReactPointerEvent<SVGSVGElement>) => {
    if (event.button !== 0) return;

    // Prevent map drag/pointer capture when clicking on interactive sensors or flight deck windows
    const target = event.target as Element | null;
    const isInteractive = Boolean(
      target?.closest?.(
        "[data-sensor-id], [data-interactive=true], [data-window-heat]",
      ),
    );
    if (isInteractive && activePointersRef.current.size === 0) {
      return;
    }

    activePointersRef.current.set(event.pointerId, {
      clientX: event.clientX,
      clientY: event.clientY,
    });
    try {
      event.currentTarget.setPointerCapture(event.pointerId);
    } catch {
      // Ignore
    }

    if (activePointersRef.current.size === 1) {
      const point = getSvgPoint(
        event.currentTarget,
        event.clientX,
        event.clientY,
      );
      dragRef.current = {
        pointerId: event.pointerId,
        originX: point.x,
        originY: point.y,
        viewX: viewRef.current.x,
        viewY: viewRef.current.y,
      };
      pinchRef.current = null;
      setIsDragging(true);
    } else if (activePointersRef.current.size >= 2) {
      const points = Array.from(activePointersRef.current.values());
      const p1 = points[0];
      const p2 = points[1];
      const distance = Math.hypot(p2.clientX - p1.clientX, p2.clientY - p1.clientY);
      const midX = (p1.clientX + p2.clientX) / 2;
      const midY = (p1.clientY + p2.clientY) / 2;

      const svgPoint = getSvgPoint(event.currentTarget, midX, midY);
      const currentView = viewRef.current;
      const artboardX = (svgPoint.x - currentView.x) / currentView.scale;
      const artboardY = (svgPoint.y - currentView.y) / currentView.scale;

      pinchRef.current = {
        initialDistance: Math.max(10, distance),
        initialScale: currentView.scale,
        artboardPoint: { x: artboardX, y: artboardY },
      };
      dragRef.current = null;
      setIsDragging(true);
    }
  };

  const handlePointerMove = (event: ReactPointerEvent<SVGSVGElement>) => {
    if (!activePointersRef.current.has(event.pointerId)) return;
    activePointersRef.current.set(event.pointerId, {
      clientX: event.clientX,
      clientY: event.clientY,
    });

    if (activePointersRef.current.size >= 2 && pinchRef.current) {
      const points = Array.from(activePointersRef.current.values());
      const p1 = points[0];
      const p2 = points[1];
      const distance = Math.hypot(p2.clientX - p1.clientX, p2.clientY - p1.clientY);
      const midX = (p1.clientX + p2.clientX) / 2;
      const midY = (p1.clientY + p2.clientY) / 2;

      const svgPoint = getSvgPoint(event.currentTarget, midX, midY);
      const pinch = pinchRef.current;
      const ratio = distance / pinch.initialDistance;
      const newScale = clamp(pinch.initialScale * ratio, MIN_ZOOM, MAX_ZOOM);

      const newX = svgPoint.x - pinch.artboardPoint.x * newScale;
      const newY = svgPoint.y - pinch.artboardPoint.y * newScale;

      setView(
        constrainView({
          scale: newScale,
          x: newX,
          y: newY,
        }),
      );
    } else if (activePointersRef.current.size === 1 && dragRef.current) {
      const drag = dragRef.current;
      const point = getSvgPoint(
        event.currentTarget,
        event.clientX,
        event.clientY,
      );
      setView(
        constrainView({
          scale: viewRef.current.scale,
          x: drag.viewX + point.x - drag.originX,
          y: drag.viewY + point.y - drag.originY,
        }),
      );
    }
  };

  const finishDragging = (event: ReactPointerEvent<SVGSVGElement>) => {
    activePointersRef.current.delete(event.pointerId);
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      try {
        event.currentTarget.releasePointerCapture(event.pointerId);
      } catch {
        // Ignore
      }
    }

    if (activePointersRef.current.size === 1) {
      const [remainingPointerId, remainingPos] = activePointersRef.current
        .entries()
        .next().value!;
      const point = getSvgPoint(
        event.currentTarget,
        remainingPos.clientX,
        remainingPos.clientY,
      );
      dragRef.current = {
        pointerId: remainingPointerId,
        originX: point.x,
        originY: point.y,
        viewX: viewRef.current.x,
        viewY: viewRef.current.y,
      };
      pinchRef.current = null;
    } else if (activePointersRef.current.size === 0) {
      dragRef.current = null;
      pinchRef.current = null;
      setIsDragging(false);
    }
  };

  const navigateFromMinimap = (event: ReactPointerEvent<SVGSVGElement>) => {
    const point = getSvgPoint(
      event.currentTarget,
      event.clientX,
      event.clientY,
    );
    setView((current) =>
      constrainView({
        ...current,
        x: ARTBOARD_WIDTH / 2 - point.x * current.scale,
        y: ARTBOARD_HEIGHT / 2 - point.y * current.scale,
      }),
    );
  };

  const handleMinimapPointerDown = (
    event: ReactPointerEvent<SVGSVGElement>,
  ) => {
    if (event.button !== 0) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    minimapPointerRef.current = event.pointerId;
    navigateFromMinimap(event);
  };

  const handleMinimapPointerMove = (
    event: ReactPointerEvent<SVGSVGElement>,
  ) => {
    if (minimapPointerRef.current !== event.pointerId) return;
    navigateFromMinimap(event);
  };

  const finishMinimapDragging = (event: ReactPointerEvent<SVGSVGElement>) => {
    if (minimapPointerRef.current === event.pointerId) {
      minimapPointerRef.current = null;
    }
  };

  const visibleArea = {
    x: -view.x / view.scale,
    y: -view.y / view.scale,
    width: ARTBOARD_WIDTH / view.scale,
    height: ARTBOARD_HEIGHT / view.scale,
  };

  return (
    <section
      className="relative size-full overflow-hidden"
      aria-label="Vista superior del avión"
    >
      <div className="pointer-events-none absolute inset-x-0 top-0 z-20 flex h-6 justify-between px-2.5 py-2 text-[7px] text-sim-text-label">
        <span>TOP VIEW / SCHEMATIC</span>
      </div>
      <svg
        ref={mainSvgRef}
        className={`block h-full w-full touch-none select-none pb-10 max-[560px]:w-180 max-[560px]:-translate-x-26.25 ${isDragging ? "cursor-grabbing" : "cursor-grab"}`}
        viewBox="0 0 760 580"
        role="img"
        aria-label="Vista técnica del Boeing 737-800 desde arriba"
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={finishDragging}
        onPointerLeave={finishDragging}
        onPointerCancel={finishDragging}
      >
        <defs>
          <path
            id="boeing-737-800-outline"
            d="M380.7 30 L382.5 30.7 L383.9 32.1 L385.4 34.5 L388 40.7 L391.9 51.9 L395.6 64.4 L398.6 76.3 L401 87.8 L402.8 98.5 L404.1 110.8 L404.9 125.4 L405 221.5 L406.7 224 L409.5 227.6 L413.7 231.6 L431.6 244.6 L431.7 243.4 L429.9 231.9 L429.6 224.6 L430.5 214.3 L431.1 211.8 L432.3 209 L432.9 208.4 L433.9 208.1 L438.4 207.8 L450.6 207.6 L455 207.8 L456.6 208.2 L457.9 210.3 L459.6 217 L460.2 222.8 L460.2 231.3 L458.1 248 L456.1 258.3 L604.9 338.2 L602.9 337.3 L602.5 337.4 L602.5 337.9 L604.3 341.6 L605.8 346.8 L607.4 354.9 L608.3 361.7 L606.8 361.9 L606.7 360.7 L526.2 333.9 L518.4 331.3 L503.1 327.1 L502.3 327.3 L502.2 330.7 L501.2 335.5 L499.7 339.5 L499.1 339.5 L497.4 334 L496.5 326.4 L496.1 325.2 L469.4 317.9 L468.5 318.1 L468.2 321.8 L467.3 325.8 L465.8 330.1 L465.2 330.3 L463.3 323.7 L462.6 316.3 L447.7 311.9 L439 311.9 L438.3 316.4 L437.4 319.4 L436.9 319.8 L434.5 315.1 L433.5 311.9 L405.2 311.8 L405 405.2 L404.1 429.7 L402.8 445.3 L400.6 462.2 L398.3 474.5 L394.6 489.3 L474.8 544.6 L475.4 546.5 L475.2 555 L384.2 531.5 L383.1 531.8 L381.5 535 L381 542.8 L380 550.7 L379 543.7 L378.5 535.2 L376.7 531.6 L375.8 531.5 L284.8 555 L284.5 547.5 L284.8 545.2 L285.4 544.4 L365.2 489.4 L361.4 473.5 L358.8 458.7 L357.1 444.6 L355.6 425.9 L355 409.6 L355 311.9 L326.4 311.9 L325.3 315.2 L322.9 319.8 L322.6 319.7 L321.6 316.1 L320.8 311.9 L312.2 311.9 L297.4 316.1 L296.8 322.5 L295.7 327.6 L294.6 330.3 L293.9 329.5 L292.7 326.1 L291.6 321.3 L291.5 317.9 L291 317.8 L263.6 325.4 L262.9 332.1 L260.8 339.5 L260.2 339.4 L259.1 336.7 L258 332.1 L257.5 327.3 L256.8 327.1 L241 331.5 L153.6 360.4 L153.2 361.9 L151.7 361.7 L151.7 359.9 L154.2 346.5 L155.9 341 L157.5 337.7 L157.1 337.3 L154.8 338.3 L303.7 258.4 L301.2 243.4 L299.7 229.7 L299.8 221.8 L300.6 215.7 L301.8 210.9 L302.7 209 L303.6 208.1 L309.4 207.6 L321.4 207.8 L326.1 208.1 L327.2 208.5 L327.8 209.3 L329.3 213.9 L330.2 221.9 L330.1 231 L328.1 243.8 L328.3 244.6 L328.9 244.4 L345.9 231.9 L349.6 228.5 L353.5 223.7 L355 221.3 L355 128.9 L355.6 113.7 L356.9 100.2 L359 87.4 L361.8 74.1 L365.8 58.9 L370.5 44.6 L374 35.5 L375.8 32.4 L378.2 30.3 Z"
          />
          <clipPath id="boeing-737-800-clip">
            <use href="#boeing-737-800-outline" />
          </clipPath>
        </defs>
        <g transform={`translate(${view.x} ${view.y}) scale(${view.scale})`}>
          <use className="fill-sim-surface" href="#boeing-737-800-outline" />
          <image
            className="opacity-[0.68]"
            href="/boeing-737-800-details.svg"
            width="760"
            height="580"
            clipPath="url(#boeing-737-800-clip)"
            aria-hidden="true"
          />
          <LowerLobeLayer />
          {showFuel && !tp5 && <FuelSystemUnderLayer bleedShown={showPneumatic && !showEcs} />}
          {showFuel && tp5 && <FuelTp5UnderLayer bleedShown={showPneumatic && !showEcs} />}
          {showFire && <FireProtectionUnderLayer fuelShown={showFuel} />}
          {showEcs && <OverheadDuctLayer />}
          {showPneumatic && (
            <>
              <PneumaticNetworkLayer
                network={MAIN_PNEUMATIC_SYSTEM.network}
                layout={MAIN_PNEUMATIC_SYSTEM.layout}
                solution={solution}
                runtimeState={runtimeState}
                colorMode={colorMode}
                hiddenNodes={hiddenNetworkNodes}
              />
              <OverheatSensorsLayer />
              <FlightDeckWindowsLayer />
              <WindshieldWipersLayer />
            </>
          )}
          {showEcs && <PackMockupLayer />}
          <use
            className="fill-none stroke-sim-text-muted [stroke-linecap:round] [stroke-linejoin:round] stroke-1 pointer-events-none"
            href="#boeing-737-800-outline"
          />
          {showEcs && <RamDoorsLayer />}
          {showFuel && !tp5 && (
            <FuelSystemLayer onOpenFuelingPanel={openFuelingPanel} onOpenNgsIndicator={openNgsIndicator} />
          )}
          {showFuel && tp5 && <FuelTp5Layer onOpenFuelingPanel={openFuelingPanel} />}
          {showFire && <FireProtectionLayer onOpenApuGroundPanel={openApuGroundPanel} fuelShown={showFuel} />}
          {showPneumatic && <AirDataProbesLayer />}
        </g>
      </svg>

      {showFire && openPanel === "apu-ground" && (
        <ApuGroundPanelPopover svgRef={mainSvgRef} view={view} onClose={closePanel} />
      )}
      {showFuel && !tp5 && openPanel === "fueling" && (
        <FuelingPanelPopover svgRef={mainSvgRef} view={view} onClose={closePanel} />
      )}
      {showFuel && tp5 && openPanel === "fueling" && (
        <Tp5FuelingPanelPopover svgRef={mainSvgRef} view={view} onClose={closePanel} />
      )}
      {showFuel && !tp5 && openPanel === "ngs" && (
        <NgsIndicatorPopover svgRef={mainSvgRef} view={view} onClose={closePanel} />
      )}

      <div
        data-export-exclude
        className="absolute bottom-11 left-2.5 z-20 w-36 border border-sim-border bg-sim-surface shadow-xl max-[560px]:w-28"
      >
        <div className="p-1.5">
          <svg
            className="block aspect-38/29 w-full touch-none cursor-crosshair bg-sim-surface"
            viewBox="0 0 760 580"
            role="img"
            aria-label="Minimapa interactivo de la vista del avión"
            onPointerDown={handleMinimapPointerDown}
            onPointerMove={handleMinimapPointerMove}
            onPointerUp={finishMinimapDragging}
            onPointerCancel={finishMinimapDragging}
          >
            <use
              className="fill-cockpit-fill-base stroke-cockpit-stroke"
              href="#boeing-737-800-outline"
              strokeWidth="5"
            />
            <rect
              className="fill-sim-accent/10 stroke-sim-accent"
              x={visibleArea.x}
              y={visibleArea.y}
              width={visibleArea.width}
              height={visibleArea.height}
              strokeWidth="5"
            />
          </svg>
        </div>
        <div
          className="flex w-full items-center border-t border-sim-border text-sim-text-muted"
          aria-label="Controles de zoom"
        >
          <button
            className="size-7 shrink-0 cursor-pointer border-r border-sim-border bg-transparent text-sm hover:bg-sim-bg hover:text-sim-text-strong disabled:cursor-default disabled:opacity-30"
            type="button"
            onClick={() => changeZoom(-BUTTON_ZOOM_STEP)}
            disabled={view.scale === MIN_ZOOM}
            aria-label="Alejar"
          >
            −
          </button>
          <output
            className="min-w-0 flex-1 text-center text-[8px] tabular-nums"
            aria-live="polite"
          >
            {Math.round(view.scale * 100)}%
          </output>
          <button
            className="size-7 shrink-0 cursor-pointer border-l border-sim-border bg-transparent text-sm hover:bg-sim-bg hover:text-sim-text-strong disabled:cursor-default disabled:opacity-30"
            type="button"
            onClick={() => changeZoom(BUTTON_ZOOM_STEP)}
            disabled={view.scale === MAX_ZOOM}
            aria-label="Acercar"
          >
            +
          </button>
          <button
            className="h-7 shrink-0 cursor-pointer border-l border-sim-border bg-transparent px-1.5 text-[7px] tracking-wider hover:bg-sim-bg hover:text-sim-text-strong disabled:cursor-default disabled:opacity-30"
            type="button"
            onClick={() => setView(INITIAL_VIEW)}
            disabled={
              view.scale === INITIAL_VIEW.scale &&
              view.x === INITIAL_VIEW.x &&
              view.y === INITIAL_VIEW.y
            }
            aria-label="Restablecer vista completa"
          >
            FIT
          </button>
        </div>
      </div>

      <div
        // The legend outgrows the bar with the FIRE and FUEL entries: the wheel scrolls it sideways
        onWheel={(event) => {
          if (Math.abs(event.deltaY) > Math.abs(event.deltaX)) {
            event.currentTarget.scrollLeft += event.deltaY;
          }
        }}
        className="absolute right-2.5 bottom-1.75 left-2.5 z-30 flex h-8 items-center overflow-x-auto border border-sim-border bg-sim-surface px-2 text-[7px] tracking-wider text-sim-text-muted whitespace-nowrap gap-x-2 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        {/* Air colours and accessories: only with the air systems shown */}
        {showAirLegend && (
          <>
          <div className="flex h-full shrink-0 items-center gap-1.5 border-r border-sim-border pr-2">
            <span className="text-[6.5px] tracking-[0.16em]">COLOR</span>
            <div
              className="flex"
              role="group"
              aria-label="Color de la red según variable"
            >
              {(["temperature", "pressure"] as const).map((mode) => (
                <button
                  key={mode}
                  type="button"
                  className={`h-5 cursor-pointer border px-2 text-[6.5px] tracking-wider transition-colors ${
                    colorMode === mode
                      ? "border-sim-accent bg-sim-accent/15 text-sim-text-strong"
                      : "border-sim-border bg-transparent text-sim-text-muted hover:bg-sim-bg hover:text-sim-text-strong"
                  }`}
                  onClick={() => setColorMode(mode)}
                  aria-pressed={colorMode === mode}
                >
                  {mode === "temperature" ? "TEMP" : "PRESS"}
                </button>
              ))}
            </div>

            <div className="w-36 shrink-0">
              <div className="flex items-center gap-1.5">
                <div
                  className="h-2 flex-1 border border-white/15"
                  style={{ backgroundImage: COLOR_SCALE_GRADIENTS[colorMode] }}
                  aria-hidden="true"
                />
                <span className="w-4 text-[6px] text-sim-text-strong">
                  {colorMode === "temperature" ? "°C" : "PSI"}
                </span>
              </div>
              <div className="relative mt-0.5 mr-5 h-1.5 text-[5.5px] leading-none tabular-nums text-sim-text-muted">
                {COLOR_SCALE_VALUES[colorMode].map((value, index, values) => {
                  const maximum = values.at(-1) ?? 1;
                  const position = (value / maximum) * 100;

                  return (
                    <span
                      key={value}
                      className={`absolute ${
                        index === 0
                          ? "translate-x-0"
                          : index === values.length - 1
                            ? "-translate-x-full"
                            : "-translate-x-1/2"
                      }`}
                      style={{ left: `${position}%` }}
                    >
                      {value}
                    </span>
                  );
                })}
              </div>
            </div>
            <span className="sr-only" aria-live="polite">
              Colores según{" "}
              {colorMode === "temperature" ? "temperatura" : "presión"}
            </span>
          </div>

          <span className="flex shrink-0 items-center gap-0.5">
            <PneumaticSourceLegendIcon colorMode={colorMode} />
            <span>AIR SOURCE</span>
          </span>

          {MAIN_ACCESSORY_LEGEND.map((item) => (
            <span key={item.kind} className="flex shrink-0 items-center gap-0.5">
              <PneumaticAccessoryLegendIcon
                kind={item.kind}
                colorMode={colorMode}
              />
              <span>{item.label}</span>
            </span>
          ))}
          </>
        )}

        {/* FIRE and FUEL draw their shutoff valves with the network symbol */}
        {!showAirLegend && (
          <span className="flex shrink-0 items-center gap-0.5">
            <PneumaticAccessoryLegendIcon kind="on-off" colorMode={colorMode} />
            <span>SHUTOFF</span>
          </span>
        )}

        {showFire && (
          <>
            <span className="h-4 shrink-0 border-l border-sim-border" aria-hidden="true" />
            {FIRE_LEGEND.map((item) => (
              <span key={item.kind} className="flex shrink-0 items-center gap-0.5">
                <FireLegendIcon kind={item.kind} />
                <span>{item.label}</span>
              </span>
            ))}
          </>
        )}

        {showFuel && (
          <>
            <span className="h-4 shrink-0 border-l border-sim-border" aria-hidden="true" />
            {FUEL_LEGEND.filter((item) => !tp5 || (item.kind !== "scavenge" && item.kind !== "tank")).map((item) => (
              <span key={item.kind} className="flex shrink-0 items-center gap-0.5">
                <FuelLegendIcon kind={item.kind} />
                <span>{item.kind === "jet-pump" && tp5 ? "WATER EJECTOR" : item.label}</span>
              </span>
            ))}
            {tp5 &&
              FUEL_TP5_LEGEND.map((item) => (
                <span key={item.kind} className="flex shrink-0 items-center gap-0.5">
                  <FuelTp5LegendIcon kind={item.kind} />
                  <span>{item.label}</span>
                </span>
              ))}
          </>
        )}
      </div>
    </section>
  );
}
