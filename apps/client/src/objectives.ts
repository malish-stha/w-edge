import { COLOSSUS, ISLES, MANTLES, MAX_LEVEL, ORIGIN_QUESTS, RIM_Z, SEA_LEVEL, SHRINE, UNLOCK_LEVELS, isleRadius, type World } from "@worlds-edge/shared";
import type { PlayerView } from "./session.ts";

/** What to do next, and where. */
export interface Objective {
  id: string;
  title: string;
  text: string;
  /** How to do it, for someone who has just arrived. */
  tip: string;
  at: { x: number; y: number; z: number };
}

/** Which isle to hunt on at each level: near and gentle first, nearer the edge later. */
const HUNTS = [0, 1, 2, 4];

/** Lines under a place's name when you arrive. */
const PLACES: Record<string, string> = {
  harbour: "Where every flight begins",
  "isle-0": "Something scuttles in the long grass",
  "isle-1": "Wind in the high pines",
  "isle-2": "They meant to stay one night",
  "isle-3": "The rock is still warm",
  "isle-4": "The harvest waits for no one",
  "isle-5": "Keep to the lit path",
  "isle-6": "No questions, no names",
  "isle-7": "Last sweet water before the edge",
  "isle-8": "What the current brought back",
  settlement: "Below the falls, at the end of the sea",
};

/** The step the player is on. The order: wake the mantle, finish the origin quest, hunt to level 5, face the Colossus. */
export function currentObjective(p: PlayerView, world: World): Objective {
  const shrine = { x: SHRINE.x, y: SHRINE.y + 3, z: SHRINE.z };
  const mantle = MANTLES.find((m) => m.id === p.mantle)?.name ?? "your";
  if (!p.mantleAwakened) {
    return { id: "awaken", title: "A power sleeps", text: `Awaken the ${mantle} mantle at the shrine`, tip: "W A S D to move, Shift to run, E at the shrine", at: shrine };
  }
  const quest = ORIGIN_QUESTS[p.origin];
  if (quest && p.questStep === 0) {
    return { id: "quest0", title: quest.title, text: quest.step0Text, tip: "Space to jump, Space again in the air to fly", at: { x: quest.target.x, y: quest.target.y + 2.5, z: quest.target.z } };
  }
  if (quest && p.questStep === 1) {
    return { id: "quest1", title: quest.title, text: quest.step1Text, tip: p.level >= UNLOCK_LEVELS.boostDive ? "Hold Shift in flight to boost, look down to dive" : "Ctrl to descend and land, then E at the shrine", at: shrine };
  }
  if (p.level < Math.min(MAX_LEVEL, COLOSSUS.minLevel)) {
    const i = HUNTS[Math.min(HUNTS.length, p.level) - 1], isle = ISLES[i];
    const name = world.areas.find((a) => a.id === `isle-${i}`)?.name ?? "the isles";
    return {
      id: `hunt${p.level}`, title: "Prove yourself", text: `Hunt on ${name} until level ${p.level + 1}`,
      tip: "Left mouse to strike, right mouse for your class, 1 to 4 for the mantle", at: { x: isle.x, y: isle.top + 9, z: isle.z },
    };
  }
  return {
    id: "colossus", title: "The Drowned Colossus", text: "Find the arch below the World's Edge",
    tip: "Dive over the falls. Bring up to three friends (P)", at: { x: COLOSSUS.gate.x, y: COLOSSUS.gate.y + 6, z: COLOSSUS.gate.z },
  };
}

/** The named place at a position, or null on the open sea. */
export function placeAt(world: World, x: number, y: number, z: number): { id: string; name: string; line: string } | null {
  let id: string | null = null;
  if (z < RIM_Z - 8 && y < SEA_LEVEL - 60) id = "settlement";
  else if (Math.abs(x) < 122 && Math.abs(z) < 130 && y < 70) id = "harbour";
  else {
    const i = ISLES.findIndex((isle, n) => Math.hypot(x - isle.x, z - isle.z) < isleRadius(n) + 6 && y > isle.top - 8 && y < isle.top + 40);
    if (i >= 0) id = `isle-${i}`;
  }
  const area = id && world.areas.find((a) => a.id === id);
  return area ? { id: area.id, name: area.name, line: PLACES[area.id] ?? "" } : null;
}
