import type { SkillFxKind } from "@worlds-edge/shared";
import { CUTS } from "./arts.ts";
import type { InkLook } from "./impact.ts";

/**
 * How each power's impact frame is drawn. The tide is painted in brush strokes,
 * the storm in forks, stone in broken ground, blades in crescents; and each art
 * has a page of its own.
 */
const TIDE = { paper: "#eaf8ff", ink: "#04203a" }, STORM = { paper: "#f3f5ff", ink: "#0a0a26" }, NIGHT = { paper: "#0a0f2c", ink: "#eaf3ff" }, STONE = { paper: "#fff0d8", ink: "#2b0f04" };
export const INK: Record<SkillFxKind, InkLook> = {
  undertow: { ...TIDE, motif: "swirl" }, riptide: { paper: "#052a4a", ink: "#e6fbff", motif: "swirl", circle: true }, surge: { ...TIDE, motif: "swirl" }, surface: { ...TIDE, motif: "star" },
  cutter: { ...TIDE, motif: "slash" }, moon: { paper: "#06264a", ink: "#f0fbff", motif: "swirl", circle: true },
  chain: { ...STORM, motif: "bolts" }, static: { ...STORM, motif: "bolts" }, tempest: { ...NIGHT, motif: "bolts", circle: true }, updraft: { ...STORM, motif: "swirl" },
  cyclone: { ...STORM, motif: "swirl" }, spear: { ...NIGHT, motif: "bolts" },
  slam: { ...STONE, motif: "cracks" }, hurl: { ...STONE, motif: "star" }, leap: { ...STONE, motif: "cracks" }, colossal: { paper: "#ff9a2e", ink: "#1f0802", motif: "cracks" },
  grasp: { ...STONE, motif: "cracks" }, peak: { paper: "#ff8a2b", ink: "#1f0802", motif: "cracks" },
  riposte: { paper: "#fff6d8", ink: "#241503", motif: "star" }, breakwater: { ...TIDE, motif: "star" },
  twin: { paper: "#f3e6ff", ink: "#150526", motif: "swirl" },
  verdict: { paper: "#050203", ink: "#fff3e6", circle: true },
  sever: { paper: "#f7f0dc", ink: "#190f33", circle: true, cuts: CUTS },
  mirror: { paper: "#eefaff", ink: "#0b2036", motif: "shards" },
  sunfall: { paper: "#ffd23a", ink: "#2a0703", motif: "star" },
  king: { paper: "#e2230f", ink: "#120204", circle: true, motif: "cracks" },
  echoes: { paper: "#ffe9ef", ink: "#26061a", motif: "cuts" },
  volley: { paper: "#f4ffd2", ink: "#10210a", motif: "rain" },
  gates: { paper: "#ffd87a", ink: "#1f1204", motif: "slabs" },
  leviathan: { paper: "#062a28", ink: "#dcfff0", motif: "jaws" },
};
/** Ordinary finishing blows, by weapon. */
export const FINISH_INK: Record<string, InkLook> = { saber: { motif: "slash" }, lancer: { motif: "star" }, vanguard: { motif: "cracks" }, archer: { motif: "star" } };
