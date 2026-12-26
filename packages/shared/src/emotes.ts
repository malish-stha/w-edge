import { Mode, type MoveInput, type MoveState } from "./movement.ts";

export interface EmoteDef {
  /** Also the name of its clip (scripts/blender/moments.py). */
  id: string;
  name: string;
  /** How long it lasts. 0: until they do something else. */
  seconds: number;
}

/** In the order they stand on the wheel, clockwise from the top. */
export const EMOTES = [
  { id: "wave", name: "Wave", seconds: 1.75 },
  { id: "dance", name: "Dance", seconds: 0 },
  { id: "laugh", name: "Laugh", seconds: 2.85 },
  { id: "sit", name: "Sit", seconds: 0 },
  { id: "bow", name: "Bow", seconds: 2.15 },
  { id: "taunt", name: "Taunt", seconds: 2.35 },
  { id: "cheer", name: "Cheer", seconds: 1.8 },
  { id: "point", name: "Point", seconds: 2.05 },
] as const satisfies readonly EmoteDef[];
export type EmoteId = (typeof EMOTES)[number]["id"];

/** What everyone can see: which emote, and a number that changes each time one begins (the same one can be asked for twice). */
export interface Emoting { emote: string; emoteCount: number }

/** Only standing still on the ground with nothing else in hand. */
export const canEmote = (p: Pick<MoveState, "mode" | "downTime" | "dodgeTime" | "attackTime" | "vx" | "vz">) =>
  p.mode === Mode.Ground && p.downTime <= 0 && p.dodgeTime <= 0 && p.attackTime <= 0 && Math.hypot(p.vx, p.vz) < 1.5;

/** Begin one, if it is a real one and they are free to. Says how long it lasts, or null. */
export function startEmote(p: Emoting & Parameters<typeof canEmote>[0], id: unknown): number | null {
  const def = EMOTES.find((e) => e.id === id);
  if (!def || !canEmote(p)) return null;
  p.emote = def.id;
  p.emoteCount = ((p.emoteCount || 0) + 1) % 256;
  return def.seconds || Infinity;
}

/** Doing anything at all ends an emote; looking round doesn't. */
export const endsEmote = (input: Pick<MoveInput, "moveX" | "moveZ" | "buttons">) => input.moveX !== 0 || input.moveZ !== 0 || input.buttons !== 0;
