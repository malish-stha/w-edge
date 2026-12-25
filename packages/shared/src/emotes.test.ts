import assert from "node:assert/strict";
import { test } from "node:test";
import { EMOTES, canEmote, endsEmote, startEmote } from "./emotes.ts";
import { Buttons, Mode, createMoveState } from "./movement.ts";

const standing = () => ({ ...createMoveState({ x: 0, y: 0, z: 0 }), mode: Mode.Ground, emote: "", emoteCount: 0 });

test("an emote begins, and the same one again counts as new", () => {
  const p = standing();
  assert.equal(startEmote(p, "wave"), EMOTES[0].seconds);
  assert.deepEqual([p.emote, p.emoteCount], ["wave", 1]);
  startEmote(p, "wave");
  assert.equal(p.emoteCount, 2);
  p.emoteCount = 255;
  startEmote(p, "bow");
  assert.equal(p.emoteCount, 0, "it has to fit in a byte");
});

test("sitting and dancing last until something ends them", () => {
  for (const id of ["sit", "dance"]) assert.equal(startEmote(standing(), id), Infinity);
});

test("only real emotes, and only standing still on the ground", () => {
  const p = standing();
  for (const id of ["", "moonwalk", 3, null, undefined, { id: "wave" }]) assert.equal(startEmote(p, id), null);
  for (const busy of [{ mode: Mode.Flight }, { mode: Mode.Air }, { downTime: 2 }, { dodgeTime: 0.1 }, { attackTime: 0.2 }, { vx: 6 }]) {
    const q = { ...standing(), ...busy };
    assert.equal(canEmote(q), false);
    assert.equal(startEmote(q, "wave"), null);
    assert.equal(q.emote, "");
  }
});

test("moving or pressing anything ends it; looking round doesn't", () => {
  assert.equal(endsEmote({ moveX: 0, moveZ: 0, buttons: 0 }), false);
  assert.equal(endsEmote({ moveX: 0, moveZ: 100, buttons: 0 }), true);
  assert.equal(endsEmote({ moveX: 0, moveZ: 0, buttons: Buttons.AttackPressed }), true);
});
