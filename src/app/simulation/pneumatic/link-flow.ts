// Sentido del caudal en la red neumática, sólo para dibujarlo.
//
// El solver propaga presión pero no calcula caudal. Acá se deduce de forma
// cualitativa: el aire sale de las fuentes energizadas y llega a los consumos
// (nodos sink y el lado frío de los precoolers, que descarga a la atmósfera).
// Un tramo presurizado que termina en una válvula cerrada o en un check valve
// a contramano no tiene caudal.

import type {
  PneumaticLink,
  PneumaticNetwork,
  PneumaticNode,
  PneumaticRuntimeState,
  PneumaticSolution,
} from "./types";

/** Sentido respecto del link: `forward` va de `from` a `to`. */
export type LinkFlow = "forward" | "reverse";

const isOpen = (node: PneumaticNode, runtime: PneumaticRuntimeState) =>
  node.kind !== "accessory" || (runtime.accessories[node.id]?.open ?? node.accessory.normallyOpen);

/** El aire que entra a `node` por `link`, ¿puede seguir por los otros links? */
function passesThrough(node: PneumaticNode, link: PneumaticLink, runtime: PneumaticRuntimeState) {
  if (!isOpen(node, runtime)) return false;
  if (node.kind !== "accessory") return node.kind === "junction" || node.kind === "source";
  const { kind, inletLinkId, coldInletLinkId } = node.accessory;
  // El aire frío del precooler sale por la borda, no al lado caliente
  if (link.id === coldInletLinkId) return false;
  // Check valves y precoolers sólo admiten caudal por su entrada declarada
  if (inletLinkId !== undefined && (kind.startsWith("check-valve") || coldInletLinkId !== undefined)) {
    return link.id === inletLinkId;
  }
  return true;
}

/** Salidas permitidas de un nodo que conduce (no la entrada fría del precooler). */
function canExitBy(node: PneumaticNode, link: PneumaticLink) {
  return node.kind !== "accessory" || link.id !== node.accessory.coldInletLinkId;
}

/** Nodo donde termina el caudal: un consumo o el lado frío de un precooler. */
function isSink(node: PneumaticNode, link: PneumaticLink) {
  return node.kind === "sink" || (node.kind === "accessory" && link.id === node.accessory.coldInletLinkId);
}

type OrientedLink = { link: PneumaticLink; upstream: string; downstream: string };

/**
 * BFS desde las fuentes: cada link activo queda orientado en el sentido en que
 * lo recorre el aire por primera vez (aguas arriba → aguas abajo). `arrival`
 * es la distancia recorrida por el aire hasta cada nodo, sumando `linkLength`.
 */
function orientActiveLinks(
  network: PneumaticNetwork,
  runtime: PneumaticRuntimeState,
  solution: PneumaticSolution,
  linkLength: (linkId: string) => number = () => 1,
) {
  const nodeById = new Map(network.nodes.map((node) => [node.id, node]));
  const activeLinks = network.links.filter((link) => solution.links[link.id]?.state === "active");
  const linksByNode = new Map<string, PneumaticLink[]>();
  for (const link of activeLinks) {
    for (const id of [link.from, link.to]) {
      if (!linksByNode.has(id)) linksByNode.set(id, []);
      linksByNode.get(id)!.push(link);
    }
  }

  const oriented = new Map<string, OrientedLink>();
  const arrival = new Map<string, number>();
  const queue: string[] = [];
  for (const node of network.nodes) {
    if (node.kind === "source" && runtime.sources[node.id]?.enabled) {
      arrival.set(node.id, 0);
      queue.push(node.id);
    }
  }
  while (queue.length > 0) {
    const currentId = queue.shift()!;
    const current = nodeById.get(currentId)!;
    for (const link of linksByNode.get(currentId) ?? []) {
      if (oriented.has(link.id) || !canExitBy(current, link)) continue;
      const nextId = link.from === currentId ? link.to : link.from;
      oriented.set(link.id, { link, upstream: currentId, downstream: nextId });
      if (arrival.has(nextId)) continue;
      arrival.set(nextId, arrival.get(currentId)! + linkLength(link.id));
      if (passesThrough(nodeById.get(nextId)!, link, runtime)) queue.push(nextId);
    }
  }
  return { nodeById, oriented, arrival };
}

/** Orden de llegada del aire a un link presurizado, para animar su llenado. */
export interface LinkOrder {
  /** El aire entra por `to` (recorre el link al revés de como está dibujado). */
  reverse: boolean;
  /** Distancia recorrida por el aire hasta la entrada del link. */
  arrival: number;
}

export function computeLinkOrder(
  network: PneumaticNetwork,
  runtime: PneumaticRuntimeState,
  solution: PneumaticSolution,
  linkLength: (linkId: string) => number,
): Record<string, LinkOrder> {
  const { oriented, arrival } = orientActiveLinks(network, runtime, solution, linkLength);
  return Object.fromEntries(
    [...oriented.values()].map(({ link, upstream }) => [
      link.id,
      { reverse: upstream !== link.from, arrival: arrival.get(upstream)! },
    ]),
  );
}

export function computeLinkFlows(
  network: PneumaticNetwork,
  runtime: PneumaticRuntimeState,
  solution: PneumaticSolution,
): Record<string, LinkFlow> {
  const { nodeById, oriented } = orientActiveLinks(network, runtime, solution);

  // 2. Hacia atrás desde los consumos: sólo hay caudal en los links que
  //    terminan, directa o indirectamente, en un sink.
  const outgoing = new Map<string, string[]>();
  for (const { link, upstream } of oriented.values()) {
    if (!outgoing.has(upstream)) outgoing.set(upstream, []);
    outgoing.get(upstream)!.push(link.id);
  }
  const flowing = new Set<string>();
  const memo = new Map<string, boolean>();
  const reachesSink = (linkId: string, path: Set<string>): boolean => {
    if (memo.has(linkId)) return memo.get(linkId)!;
    if (path.has(linkId)) return false;
    path.add(linkId);
    const { link, downstream } = oriented.get(linkId)!;
    const node = nodeById.get(downstream)!;
    let result = isSink(node, link);
    if (passesThrough(node, link, runtime)) {
      for (const next of outgoing.get(downstream) ?? []) {
        if (next !== linkId && reachesSink(next, path)) result = true;
      }
    }
    path.delete(linkId);
    memo.set(linkId, result);
    return result;
  };
  for (const linkId of oriented.keys()) if (reachesSink(linkId, new Set())) flowing.add(linkId);

  return Object.fromEntries(
    [...flowing].map((id) => {
      const { link, upstream } = oriented.get(id)!;
      return [id, upstream === link.from ? "forward" : "reverse"] as const;
    }),
  );
}
