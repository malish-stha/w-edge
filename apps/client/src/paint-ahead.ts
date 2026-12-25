import { ICONS, icon } from "./icons.ts";

/**
 * Paints, once and all but invisibly, every kind of overlay that first shows up
 * in the middle of a fight. Browsers build the painter for each new gradient or
 * soft shadow the first time they meet it, which holds up the whole screen for
 * about a tenth of a second: better on the title screen than on the first hit.
 */
const hex = (cls: string, left = 0, art = "") => `<div class="slot ${cls}" style="--left:${left}"><div class="hex"><div class="art">${art && icon(art)}</div><div class="sweep"></div><b>3</b></div></div>`;
const radial = (stop: string) => `<div style="width:60px;height:40px;background:radial-gradient(ellipse at center, transparent ${stop}"></div>`;

export function paintAhead() {
  const box = document.createElement("div");
  box.id = "paint-ahead";
  box.setAttribute("aria-hidden", "true");
  box.innerHTML = [
    hex("waiting", 62), hex("waiting back"), hex("ult waiting", 30), hex("ult charged"), hex("locked"),
    ...["own", "forbidden"].flatMap((c) => [hex(c), hex(`${c} waiting`, 62), hex(`${c} back`), hex(`${c} locked`)]),
    // An icon with fine curves is drawn differently as it pops, and that has to be learnt too.
    ...ICONS.map((name) => hex("own back", 0, name)),
    ["", "weak", "blocked", "broke", "xp", "hurt", "marks"].map((c) => `<div class="popup ${c}">25 PARRY!</div>`).join(""),
    radial("52%, rgba(190, 26, 16, 0.6))"), radial("58%, rgba(150, 14, 10, 0.55))"),
    `<div style="position:relative;width:640px;height:200px"><div id="cut-in" style="--tint:#ff9b3d"><div><div><strong>Power</strong></div></div></div></div>`,
    `<div class="bar hp low" style="width:80px"><div style="width:50%;height:10px"></div></div>`,
    `<div class="enemy-bar staggered"><div class="eguard"><div style="width:30px;height:5px"></div></div></div>`,
  ].join("");
  document.body.append(box);
  setTimeout(() => box.remove(), 1500);
}
