import {
  getPneumaticColor,
  type PneumaticLayout,
  type PneumaticColorMode,
  type PneumaticNetwork,
  type PneumaticNode,
  type PneumaticRuntimeState,
  type PneumaticSolution,
  type Point,
  type SolvedNodeState,
} from "../simulation/pneumatic/types";
import {
  KNOWN_CONSUMERS,
  PNEUMATIC_NODE,
} from "../simulation/pneumatic/main-network";
import {
  usePneumatic,
  INTERACTIVE_MANUAL_VALVES,
} from "../simulation/pneumatic/pneumatic-context";
import { LINE, VALVE_SCALE, modulatingVaneAngle } from "./plan-view-style";
import { FlowDashes } from "./plan-view-glyphs";
import { computeLinkFlows } from "../simulation/pneumatic/link-flow";
import { useCallback, useMemo } from "react";
import { FrontOverlay, usePressureFront } from "./pressure-front";

export { VALVE_SCALE };

type PneumaticNetworkLayerProps = {
  network: PneumaticNetwork;
  layout: PneumaticLayout;
  solution: PneumaticSolution;
  runtimeState?: PneumaticRuntimeState;
  colorMode?: PneumaticColorMode;
  /** Consumers drawn by another layer: skipped together with the links that reach them. */
  hiddenNodes?: ReadonlySet<string>;
};


function pointsToPath(points: Point[]) {
  return points
    .map((point, index) => `${index === 0 ? "M" : "L"} ${point.x} ${point.y}`)
    .join(" ");
}

/** Size of every valve symbol (network and ECS mockup); precoolers and air starters keep theirs. */
/** Size of the pressure source markers (engine stages, fan air, APU, ground air). */
const SOURCE_SCALE = 0.7;

function getValveAngle(
  nodeId: string,
  point: Point,
  network: PneumaticNetwork,
  layout: PneumaticLayout,
): number {
  const outgoing = network.links.find((l) => l.from === nodeId);
  if (outgoing) {
    const route = layout.linkRoutes[outgoing.id];
    if (route && route.length >= 2) {
      const dx = route[1].x - point.x;
      const dy = route[1].y - point.y;
      return (Math.atan2(dy, dx) * 180) / Math.PI;
    }
  }
  const incoming = network.links.find((l) => l.to === nodeId);
  if (incoming) {
    const route = layout.linkRoutes[incoming.id];
    if (route && route.length >= 2) {
      const prev = route[route.length - 2];
      const dx = point.x - prev.x;
      const dy = point.y - prev.y;
      return (Math.atan2(dy, dx) * 180) / Math.PI;
    }
  }
  return 0;
}

function ValveNode({
  node,
  point,
  solved,
  angle,
  isOpen,
  opening,
  colorMode,
  showTitle = true,
  isInteractive = false,
  interactiveLabel,
  onToggle,
}: {
  node: Extract<PneumaticNode, { kind: "accessory" }>;
  point: Point;
  solved: SolvedNodeState;
  angle: number;
  isOpen: boolean;
  /** Modulating valves: how far open (0–1); the vane turns toward the duct axis. */
  opening?: number;
  colorMode: PneumaticColorMode;
  showTitle?: boolean;
  isInteractive?: boolean;
  interactiveLabel?: string;
  onToggle?: () => void;
}) {
  const valveKind = node.accessory.kind;

  const isReverseCheck =
    valveKind === "check-valve-reverse" ||
    valveKind === "check-valve-invert" ||
    valveKind === "check-valve-rev";
  const isCheckValve = valveKind === "check-valve" || isReverseCheck;
  const isPrecooler =
    valveKind === "precooler" ||
    valveKind === "precooler-reverse" ||
    valveKind === "heat-exchanger";
  // Redondeado: atan2 puede diferir en el último bit entre Node (SSR) y el navegador → hydration mismatch
  const rawAngle = valveKind === "starter-turbine" ? 0 : isReverseCheck ? angle + 180 : angle;
  const effectiveAngle = Math.round(rawAngle * 100) / 100;
  const glyphScale = isPrecooler || valveKind === "starter-turbine" ? 1 : VALVE_SCALE;
  const isEnergized = solved.energized;
  const mediumColor = isEnergized
    ? getPneumaticColor(solved, colorMode)
    : "#ef4444";

  return (
    <g
      data-node-id={node.id}
      data-node-kind="accessory"
      data-valve-kind={valveKind}
      data-energized={isEnergized}
      data-valve-open={isOpen}
      data-interactive={isInteractive ? "true" : undefined}
      transform={`translate(${point.x} ${point.y})`}
      className={`select-none ${isInteractive ? "cursor-pointer group focus:outline-none" : "cursor-pointer"}`}
      tabIndex={isInteractive ? 0 : undefined}
      role={isInteractive ? "button" : undefined}
      aria-pressed={isInteractive ? isOpen : undefined}
      aria-label={
        isInteractive
          ? `${interactiveLabel}: ${isOpen ? "Abierta" : "Cerrada"}. Clic para alternar.`
          : undefined
      }
      onPointerDown={(e) => {
        if (isInteractive) e.stopPropagation();
      }}
      onMouseDown={(e) => {
        if (isInteractive) e.stopPropagation();
      }}
      onClick={(e) => {
        if (isInteractive) {
          e.preventDefault();
          e.stopPropagation();
          onToggle?.();
        }
      }}
      onKeyDown={(e) => {
        if (isInteractive && (e.key === "Enter" || e.key === " ")) {
          e.preventDefault();
          e.stopPropagation();
          onToggle?.();
        }
      }}
    >
      {showTitle && (
        <title>
          {isInteractive
            ? `${interactiveLabel} · ${isOpen ? "ABIERTA" : "CERRADA"} (Clic para ${isOpen ? "cerrar" : "abrir"}) · ${solved.pressurePsi} PSI · ${solved.temperatureC} °C`
            : isPrecooler
              ? `Precooler / Intercambiador de calor · ${solved.pressurePsi} PSI · ${solved.temperatureC} °C`
              : isCheckValve
                ? `Válvula de retención (Check Valve) · ${solved.pressurePsi} PSI · ${solved.temperatureC} °C`
                : valveKind === "starter-turbine"
                  ? `Turbina de arranque (Air Starter Turbine) · ${solved.pressurePsi} PSI · ${solved.temperatureC} °C`
                  : valveKind === "modulating"
                    ? `Válvula moduladora / reguladora · ${isOpen ? (opening === undefined ? "Abierta" : `Abierta ${Math.round(opening * 100)} %`) : "Cerrada"} · ${solved.pressurePsi} PSI · ${solved.temperatureC} °C`
                    : valveKind === "solenoid"
                      ? `Válvula con solenoide (Solenoid Valve) · ${solved.pressurePsi} PSI · ${solved.temperatureC} °C`
                      : `Válvula ON/OFF · ${isOpen ? "Abierta" : "Cerrada"} · ${solved.pressurePsi} PSI · ${solved.temperatureC} °C`}
        </title>
      )}

      {/* Interactive hover circle indicator & hitbox for manual valves */}
      {isInteractive && (
        <>
          <circle
            r="3.8"
            fill="none"
            stroke="#ffffff"
            strokeWidth="0.4"
            strokeDasharray="1 0.8"
            className="opacity-0 transition-opacity duration-150 group-hover:opacity-85"
          />
          <circle r="5.5" fill="transparent" className="cursor-pointer" />
        </>
      )}

      <g transform={`rotate(${effectiveAngle}) scale(${glyphScale})`}>
        {/* PRECOOLER / HEAT EXCHANGER: Clean white / zinc-gray / dark surface core */}
        {isPrecooler && (
          <g>
            <rect
              x="-3.8"
              y="-2.6"
              width="7.6"
              height="5.2"
              rx="0.5"
              className="fill-sim-surface stroke-white"
              strokeWidth="0.55"
            />
            {/* Internal diamond mesh / heat exchanger fin matrix */}
            <g
              className="stroke-zinc-300"
              opacity={0.85}
              strokeWidth="0.32"
              strokeLinecap="round"
            >
              {/* Diagonals downwards-right */}
              <line x1="-3.4" y1="-1.3" x2="-2.1" y2="-2.4" />
              <line x1="-3.4" y1="0.5" x2="0.0" y2="-2.4" />
              <line x1="-3.4" y1="2.3" x2="2.1" y2="-2.4" />
              <line x1="-1.3" y1="2.4" x2="3.4" y2="-1.5" />
              <line x1="0.8" y1="2.4" x2="3.4" y2="0.3" />
              <line x1="2.9" y1="2.4" x2="3.4" y2="2.0" />

              {/* Diagonals upwards-right */}
              <line x1="-3.4" y1="1.3" x2="-2.1" y2="2.4" />
              <line x1="-3.4" y1="-0.5" x2="0.0" y2="2.4" />
              <line x1="-3.4" y1="-2.3" x2="2.1" y2="2.4" />
              <line x1="-1.3" y1="-2.4" x2="3.4" y2="1.5" />
              <line x1="0.8" y1="-2.4" x2="3.4" y2="-0.3" />
              <line x1="2.9" y1="-2.4" x2="3.4" y2="-2.0" />
            </g>
            {/* Corner reinforcement rivets */}
            <circle cx="-3.1" cy="-1.9" r="0.25" className="fill-white" />
            <circle cx="3.1" cy="-1.9" r="0.25" className="fill-white" />
            <circle cx="-3.1" cy="1.9" r="0.25" className="fill-white" />
            <circle cx="3.1" cy="1.9" r="0.25" className="fill-white" />
          </g>
        )}

        {/* CHECK VALVE: White / Zinc-Gray / Dark Surface housing with directional flow arrow */}
        {isCheckValve && (
          <g>
            <rect
              x="-2.8"
              y="-1.9"
              width="5.6"
              height="3.8"
              rx="0.5"
              className="fill-sim-surface stroke-white"
              strokeWidth="0.55"
            />
            <rect
              x="-2.0"
              y="-0.6"
              width="2.0"
              height="1.2"
              className="fill-zinc-200"
            />
            <polygon
              points="0,-1.4 2.0,0 0,1.4"
              className="fill-zinc-200"
            />
          </g>
        )}

        {/* MODULATING VALVE: White / Zinc-Gray / Dark Surface body caps with animated butterfly throttle vane */}
        {valveKind === "modulating" && (
          <g>
            <path
              d="M -2.4 -0.7 A 2.5 2.5 0 0 1 2.4 -0.7 Z"
              className="fill-sim-surface stroke-white"
              strokeWidth="0.55"
            />
            <path
              d="M -2.4 0.7 A 2.5 2.5 0 0 0 2.4 0.7 Z"
              className="fill-sim-surface stroke-white"
              strokeWidth="0.55"
            />
            {/* Animated rotating butterfly vane: white when open, gray when closed */}
            <line
              x1="-2.1"
              y1="0"
              x2="2.1"
              y2="0"
              className={isOpen ? "stroke-white" : "stroke-zinc-400"}
              strokeWidth="0.85"
              strokeLinecap="round"
              style={{
                transform: `rotate(${modulatingVaneAngle(isOpen, opening)}deg)`,
                transformOrigin: "0 0",
                transition: "transform 0.25s ease-in-out",
              }}
            />
            <circle
              r="0.5"
              className="fill-sim-surface stroke-white"
              strokeWidth="0.4"
            />
          </g>
        )}

        {/* SOLENOID VALVE: White / Zinc-Gray / Dark Surface butterfly body + bellows stem + circle with 'S' */}
        {valveKind === "solenoid" && (
          <g>
            <path
              d="M -2.2 -1.7 L -0.4 0 L -2.2 1.7 Z M 1.1 -1.7 L -0.4 0 L 1.1 1.7 Z"
              className="fill-sim-surface stroke-white"
              strokeWidth="0.55"
              strokeLinejoin="round"
            />
            {/* Animated shutoff gate */}
            <line
              x1="-0.4"
              y1="-2.1"
              x2="-0.4"
              y2="2.1"
              className={isOpen ? "stroke-white" : "stroke-zinc-400"}
              strokeWidth="0.85"
              strokeLinecap="round"
              style={{
                transform: isOpen ? "rotate(0deg)" : "rotate(90deg)",
                transformOrigin: "-0.4px 0px",
                transition: "transform 0.25s ease-in-out",
              }}
            />
            <line
              x1="1.1"
              y1="0"
              x2="2.5"
              y2="0"
              className="stroke-zinc-300"
              strokeWidth="0.45"
            />
            <path
              d="M 1.8 -0.9 Q 2.3 -0.5 1.8 0 Q 1.3 0.5 1.8 0.9"
              className="stroke-zinc-300"
              strokeWidth="0.45"
              fill="none"
            />
            <circle
              cx="4.2"
              cy="0"
              r="1.6"
              className="fill-sim-surface stroke-white"
              strokeWidth="0.55"
            />
            <text
              x="4.2"
              y="0.8"
              textAnchor="middle"
              fontSize={2.2}
              fontWeight="bold"
              className="fill-white font-sim-sans"
            >
              S
            </text>
            <line
              x1="4.2"
              y1="-1.6"
              x2="4.2"
              y2="-2.2"
              className="stroke-zinc-300"
              strokeWidth="0.45"
            />
          </g>
        )}

        {/* STARTER TURBINE: Vertical radial/axial air turbine matching technical schematic */}
        {valveKind === "starter-turbine" && (
          <g>
            {/* Wide rotor wheel base on top */}
            <rect
              x="-2.7"
              y="-3.0"
              width="5.4"
              height="0.75"
              rx="0.25"
              className="fill-zinc-200 stroke-white"
              strokeWidth="0.38"
            />
            {/* Horn/funnel body tapering downwards to bottom nozzle */}
            <path
              d="M -2.5 -2.25 Q -0.9 0.2 -0.75 1.6 L 0.75 1.6 Q 0.9 0.2 2.5 -2.25 Z"
              className="fill-sim-surface stroke-white"
              strokeWidth="0.45"
            />
            {/* Fine inner contour of color when energized with flow */}
            {isEnergized && solved.pressurePsi > 0 && (
              <path
                d="M -2.1 -2.0 Q -0.75 0.15 -0.55 1.3 L 0.55 1.3 Q 0.75 0.15 2.1 -2.0 Z"
                fill="none"
                stroke={mediumColor}
                strokeWidth="0.32"
              />
            )}
            {/* Inlet nozzle collar on bottom */}
            <rect
              x="-0.85"
              y="1.6"
              width="1.7"
              height="0.75"
              rx="0.2"
              className="fill-zinc-300 stroke-white"
              strokeWidth="0.32"
            />
            {/* Internal curved turbine blades radiating from bottom nozzle */}
            <path
              d="M -0.4 1.6 Q -0.6 0.0 -1.8 -1.8"
              className="stroke-zinc-300 fill-none"
              strokeWidth="0.32"
              strokeLinecap="round"
            />
            <path
              d="M -0.15 1.6 Q -0.2 0.0 -0.6 -2.0"
              className="stroke-zinc-300 fill-none"
              strokeWidth="0.32"
              strokeLinecap="round"
            />
            <path
              d="M 0.15 1.6 Q 0.2 0.0 0.6 -2.0"
              className="stroke-zinc-300 fill-none"
              strokeWidth="0.32"
              strokeLinecap="round"
            />
            <path
              d="M 0.4 1.6 Q 0.6 0.0 1.8 -1.8"
              className="stroke-zinc-300 fill-none"
              strokeWidth="0.32"
              strokeLinecap="round"
            />
          </g>
        )}

        {/* ON/OFF SHUTOFF VALVE: White / Zinc-Gray / Dark Surface circular housing with animated rotating bar */}
        {(valveKind === "on-off" ||
          valveKind === "shutoff-valve" ||
          !valveKind) && (
          <g>
            <circle
              r="2.2"
              className="fill-sim-surface stroke-white"
              strokeWidth="0.55"
            />
            <line
              x1="-2.1"
              y1="0"
              x2="2.1"
              y2="0"
              className={isOpen ? "stroke-white" : "stroke-zinc-400"}
              strokeWidth="0.85"
              strokeLinecap="round"
              style={{
                transform: isOpen ? "rotate(0deg)" : "rotate(90deg)",
                transformOrigin: "0 0",
                transition: "transform 0.25s ease-in-out",
              }}
            />
            <circle
              r="0.5"
              className="fill-sim-surface stroke-white"
              strokeWidth="0.35"
            />
          </g>
        )}
      </g>
    </g>
  );
}

function SourceInletNode({
  node,
  point,
  solved,
  colorMode = "temperature",
  showTitle = true,
}: {
  node: Extract<PneumaticNode, { kind: "source" }>;
  point: Point;
  solved: SolvedNodeState;
  colorMode?: PneumaticColorMode;
  showTitle?: boolean;
}) {
  const isEnergized = solved.energized;
  const mediumColor = getPneumaticColor(solved, colorMode);

  return (
    <g
      data-node-id={node.id}
      data-node-kind="source"
      data-source-kind={node.sourceKind}
      data-energized={isEnergized}
      transform={`translate(${point.x} ${point.y})`}
      className="cursor-pointer group select-none"
    >
      {showTitle && (
        <title>
          {`${node.label} · ${isEnergized ? `${solved.pressurePsi} PSI · ${solved.temperatureC} °C` : "OFF / STANDBY"} (Punto de toma de presión)`}
        </title>
      )}

      <g transform={`scale(${SOURCE_SCALE})`}>
        {/* Source marker follows the selected pressure/temperature color scale. */}
        <circle
          r="2.2"
          fill={isEnergized ? mediumColor : "#3f3f46"}
          stroke="#090d16"
          strokeWidth="0.5"
        />

        {/* Subtle hover indicator ring */}
        <circle
          r="4.2"
          fill="none"
          stroke={isEnergized ? mediumColor : "#71717a"}
          className="opacity-0 transition-opacity duration-150 group-hover:opacity-60"
          strokeWidth="0.5"
          strokeDasharray="1.5 1"
        />
      </g>
    </g>
  );
}

function ConsumerNode({
  node,
  point,
  solved,
  colorMode,
}: {
  node: PneumaticNode;
  point: Point;
  solved: SolvedNodeState;
  colorMode: PneumaticColorMode;
}) {
  const consumer = KNOWN_CONSUMERS[node.id];
  if (!consumer) return null;

  const isEnergized = solved.energized && solved.pressurePsi > 0;
  const mediumColor = isEnergized
    ? getPneumaticColor(solved, colorMode)
    : "#ef4444";

  const isPack = node.id === PNEUMATIC_NODE.lPack || node.id === PNEUMATIC_NODE.rPack;
  const isCowl = node.id === PNEUMATIC_NODE.eng1Cowl || node.id === PNEUMATIC_NODE.eng2Cowl;
  const isWing = node.id === PNEUMATIC_NODE.lWing || node.id === PNEUMATIC_NODE.rWing;
  // Narrower: it sits beside the PACK BAY label, above Pack L
  const isNgs = node.id === PNEUMATIC_NODE.nitrogenGeneration;

  const offsetX =
    node.id === PNEUMATIC_NODE.lPack
      ? 6
      : node.id === PNEUMATIC_NODE.rPack
        ? -6
        : node.id === PNEUMATIC_NODE.eng1Cowl
          ? 8
          : node.id === PNEUMATIC_NODE.eng2Cowl
            ? -8
            : 0;

  const offsetY = isCowl ? -0.5 : 0;

  const rotation =
    node.id === PNEUMATIC_NODE.lWing
      ? -28.2
      : node.id === PNEUMATIC_NODE.rWing
        ? 28.2
        : 0;

  const width = isPack ? 18 : isCowl || isWing || isNgs ? 16 : 22;
  const height = isCowl || isWing ? 5.5 : 8.5;
  const rx = isCowl || isWing ? 1.4 : 1.8;

  return (
    <g
      data-node-id={node.id}
      data-consumer-id={node.id}
      data-energized={isEnergized}
      transform={`translate(${point.x + offsetX} ${point.y + offsetY}) rotate(${rotation})`}
      className="cursor-pointer group select-none"
    >
      <title>
        {`${consumer.fullLabel} · ${
          isEnergized
            ? `ACTIVE (${solved.pressurePsi} PSI · ${solved.temperatureC} °C)`
            : "OFF / UNPRESSURIZED"
        }`}
      </title>

      {/* Clean card body matching technical sketch */}
      <rect
        x={-width / 2}
        y={-height / 2}
        width={width}
        height={height}
        rx={rx}
        fill="#090d16"
        stroke="#ffffff"
        strokeWidth="0.65"
      />

      {/* Fine inner contour follows the selected scale when pressurized. */}
      {isEnergized && (
        <rect
          x={-width / 2 + 0.6}
          y={-height / 2 + 0.6}
          width={width - 1.2}
          height={height - 1.2}
          rx={Math.max(0.6, rx - 0.4)}
          fill="none"
          stroke={mediumColor}
          strokeWidth="0.32"
        />
      )}

      {/* Centered technical label */}
      <text
        x={0}
        y={isCowl || isWing ? 0.65 : 0.8}
        textAnchor="middle"
        fontSize={isCowl || isWing ? 1.9 : isPack ? 2.4 : 2.1}
        fontWeight="bold"
        className="fill-white font-sim-sans tracking-wide"
      >
        {consumer.label}
      </text>
    </g>
  );
}

export function PneumaticNetworkLayer({
  network,
  layout,
  solution,
  runtimeState,
  colorMode = "temperature",
  hiddenNodes,
}: PneumaticNetworkLayerProps) {
  const { toggleManualValve } = usePneumatic();
  // Sentido del caudal por link (sólo los que llegan a un consumo)
  const linkFlows = useMemo(
    () => (runtimeState ? computeLinkFlows(network, runtimeState, solution) : {}),
    [network, runtimeState, solution],
  );

  // Frente de presión: llenado y vaciado animados de los links que cambian
  const colorOf = useCallback(
    (linkId: string) => {
      const medium = solution.links[linkId]?.medium;
      return medium ? getPneumaticColor(medium, colorMode) : "#52525b";
    },
    [solution, colorMode],
  );
  const { transitions, onDone } = usePressureFront({ network, layout, solution, runtimeState, colorOf });
  // Nodos a los que el frente todavía no llegó: todos sus links activos se están llenando
  const pendingNodes = useMemo(() => {
    const reached = new Set<string>();
    const touched = new Set<string>();
    for (const link of network.links) {
      if (solution.links[link.id]?.state !== "active") continue;
      const filling = transitions[link.id]?.kind === "fill";
      for (const id of [link.from, link.to]) {
        touched.add(id);
        if (!filling) reached.add(id);
      }
    }
    return new Set([...touched].filter((id) => !reached.has(id)));
  }, [network, solution, transitions]);
  /** Estado del nodo tal como se dibuja: sin presión hasta que llega el frente. */
  const visualNode = (id: string) =>
    pendingNodes.has(id) ? { ...solution.nodes[id], energized: false } : solution.nodes[id];

  return (
    <g
      className="fill-none [stroke-linecap:round] [stroke-linejoin:round]"
      aria-label="Red neumática calculada"
    >
      {/* 1. Duct Links */}
      {network.links
        .filter((link) => !hiddenNodes?.has(link.from) && !hiddenNodes?.has(link.to))
        .map((link) => {
          const solved = solution.links[link.id];
          const route = layout.linkRoutes[link.id];
          const path = pointsToPath(route);
          const mediumColor = solved.medium
            ? getPneumaticColor(solved.medium, colorMode)
            : "#52525b";
          const transition = transitions[link.id];
          // Mientras se llena, el link se dibuja vacío debajo del frente
          const shownState = transition?.kind === "fill" ? "inactive" : solved.state;

          return (
            <g
              key={link.id}
              data-link-id={link.id}
              data-state={solved.state}
            >
              <title>
                {solved.medium
                  ? `${solved.medium.pressurePsi} PSI · ${solved.medium.temperatureC} °C`
                  : "Sin presión"}
              </title>
              <path
                className="stroke-sim-bg"
                d={path}
                strokeWidth={LINE.major.casing}
                aria-hidden="true"
              />
              <path
                className={
                  shownState === "inactive"
                    ? "stroke-sim-line-inactive"
                    : undefined
                }
                stroke={shownState !== "inactive" ? mediumColor : undefined}
                d={path}
                strokeWidth={LINE.major.core}
                strokeDasharray={shownState === "isolated" ? "7 5" : undefined}
              />
              {transition && (
                <FrontOverlay
                  linkId={link.id}
                  transition={transition}
                  color={transition.kind === "drain" ? (transition.color ?? mediumColor) : mediumColor}
                  width={LINE.major.core}
                  onDone={onDone}
                />
              )}
              {linkFlows[link.id] && !transition && (
                <FlowDashes d={path} width={LINE.major.core} reverse={linkFlows[link.id] === "reverse"} />
              )}
            </g>
          );
        })}

      {/* 2. Junction Nodes */}
      {network.nodes
        .filter((node) => node.kind === "junction" && !KNOWN_CONSUMERS[node.id])
        .map((node) => {
          const point = layout.nodePositions[node.id];
          const solved = visualNode(node.id);
          const mediumColor = solved.energized
            ? getPneumaticColor(solved, colorMode)
            : undefined;

          return (
            <circle
              key={node.id}
              className={
                solved.energized ? undefined : "fill-sim-line-inactive"
              }
              fill={mediumColor}
              cx={point.x}
              cy={point.y}
              r="0.9"
              data-node-id={node.id}
              data-node-kind="junction"
            />
          );
        })}

      {/* 3. Accessory Valves */}
      {network.nodes
        .filter(
          (node): node is Extract<PneumaticNode, { kind: "accessory" }> =>
            node.kind === "accessory" && !hiddenNodes?.has(node.id),
        )
        .map((node) => {
          const point = layout.nodePositions[node.id];
          const solved = visualNode(node.id);
          const angle = getValveAngle(node.id, point, network, layout);
          const isOpen =
            runtimeState?.accessories[node.id]?.open ??
            node.accessory.normallyOpen;
          const opening = runtimeState?.accessories[node.id]?.opening;
          const isInteractive = Boolean(INTERACTIVE_MANUAL_VALVES[node.id]);
          const interactiveLabel = INTERACTIVE_MANUAL_VALVES[node.id];

          return (
            <ValveNode
              key={node.id}
              node={node}
              point={point}
              solved={solved}
              angle={angle}
              isOpen={isOpen}
              opening={opening}
              colorMode={colorMode}
              isInteractive={isInteractive}
              interactiveLabel={interactiveLabel}
              onToggle={() => toggleManualValve(node.id)}
            />
          );
        })}

      {/* 4. Pressure inlet sources */}
      {network.nodes
        .filter(
          (node): node is Extract<PneumaticNode, { kind: "source" }> =>
            node.kind === "source",
        )
        .map((node) => {
          const point = layout.nodePositions[node.id];
          const solved = solution.nodes[node.id];

          return (
            <SourceInletNode
              key={node.id}
              node={node}
              point={point}
              solved={solved}
              colorMode={colorMode}
            />
          );
        })}

      {/* 5. Consumer Blocks: Pack L, Pack R, Hyd Resv B, Hyd Resv A, NGS, Water Tank, Cowl TAI, Wing TAI */}
      {network.nodes
        .filter((node) => Boolean(KNOWN_CONSUMERS[node.id]) && !hiddenNodes?.has(node.id))
        .map((node) => {
          const point = layout.nodePositions[node.id];
          const solved = visualNode(node.id);

          return (
            <ConsumerNode
              key={node.id}
              node={node}
              point={point}
              solved={solved}
              colorMode={colorMode}
            />
          );
        })}
    </g>
  );
}
