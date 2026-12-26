/** Line icons for skills and markers, drawn on a 24 × 24 grid. */
const PATHS: Record<string, string> = {
  // Storm
  "Chain Lightning": `<path d="M13 2 6 12h5l-3 10 10-13h-6l3-7z"/>`,
  "Static Burst": `<circle cx="12" cy="12" r="3"/><path d="M12 2v4M12 18v4M2 12h4M18 12h4M5 5l2.6 2.6M16.4 16.4 19 19M19 5l-2.6 2.6M7.6 16.4 5 19"/>`,
  "Updraft": `<path d="M12 21V8m-4 4 4-4 4 4M5 21c0-4 2-5 2-8M19 21c0-4-2-5-2-8M8 4c2-1.6 6-1.6 8 0"/>`,
  "Tempest Crown": `<path d="m3 8 4 4 5-8 5 8 4-4-2 10H5z"/><path d="m12.6 10.500-2 3h3l-2 3"/>`,
  "Cyclone": `<path d="M3 4c4-2 14-2 18 0-3 2-14 2-18 0zM5 9c4 1.500 10 1.500 13 0M7 13c3 1.200 7 1.200 9 0M10 17c1.500.800 3.500.800 5 0M12 21l1-1.500"/>`,
  "Skybreaker": `<path d="M12 1v10l-3 0 3 11 3-11h-3M5 3l2 4-2 2 2 4M19 3l-2 4 2 2-2 4M6 22h12"/>`,
  // Tide
  "Undertow": `<path d="M12 12a2 2 0 1 0 2 2c0-3-5-3.500-6 0-1.200 4.500 5 6.800 8.500 4 4-3.200 2.500-10-3-11C7 6 3.500 10 3.500 14"/>`,
  "Focused Surge": `<path d="M2 8c4 0 6 4 10 4h9M2 16c4 0 6-4 10-4M17 8l4 4-4 4M2 12h5"/>`,
  "Surface Ride": `<path d="M2 18c2.500 0 2.500-2 5-2s2.500 2 5 2 2.500-2 5-2 2.500 2 5 2M4 12l14-3 2-4-5 2-9 1z"/>`,
  "Riptide": `<path d="M2 20h20M3 20C3 10 9 4 16 4c4 0 6 3 5 6-1-2-3-2.500-4.500-1.500C13 11 15 17 20 20"/>`,
  "Tidecutter": `<path d="M3 5c7 1 12 5 13 14M3 5c2 6 6 11 13 14M8 4c7 1 11 5 13 11M2 13l3 2M4 18l4 2"/>`,
  "Drowned Moon": `<circle cx="12" cy="11" r="7"/><path d="M14 6a5 5 0 1 0 2 8 6 6 0 0 1-2-8M2 20c2.500 0 2.500-1.500 5-1.500S9.500 20 12 20s2.500-1.500 5-1.500 2.500 1.500 5 1.500"/>`,
  // Titan
  "Stone Grasp": `<path d="M7 22v-5l-3-4 2-1.500 3 2.500V5l2.500-1 1 6V3L15 3v7l1.500-5L19 6l-1 8-2 4v4zM3 22h18"/>`,
  "Falling Peak": `<path d="M12 21 5 10l3-1 2-5 3 3 4-2-1 5 3 1zM5 3l2 3M19 2l-1 2M3 21h3M18 21h3"/>`,
  "Titan Slam": `<path d="M12 2v10m-4-4 4 4 4-4M3 17h5l2 4 3-6 2 4h6"/>`,
  "Boulder Hurl": `<path d="m13 5 5-1 3 5-2 5-6 1-4-4zM3 20l5-5M3 14l3-3M9 21l2-2"/>`,
  "Peak Leap": `<path d="m2 21 6-10 4 6 3-4 7 8zM15 9V2m-3 3 3-3 3 3"/>`,
  "Colossal Form": `<path d="M9 5a3 3 0 1 0 6 0 3 3 0 1 0-6 0M4 13c2-4 14-4 16 0l-2 4M4 13l2 4M8 11v11M16 11v11M8 17h8"/>`,
  // Classes
  "Twin Eclipse": `<circle cx="8.5" cy="12" r="5.5"/><circle cx="15.5" cy="12" r="5.5"/><path d="M12 8v8M12 1v3M12 20v3"/>`,
  "Red Verdict": `<path d="M3 21h18M5 21c1-4 2-5 2-8h10c0 3 1 4 2 8M8 10h8M9 10c0-3 .5-5 3-7 2.500 2 3 4 3 7M12 13v8"/>`,
  "Horizon Cut": `<path d="M2 17 22 6M4 5l17 13M10 2l1 3M14 22l-1-3M2 11h3M19 12h3"/>`,
  "Broken Mirror": `<path d="M12 11 4 3M12 11l9-6M12 11l8 9M12 11 7 21M12 11H2M7 6l5-3M16.500 8l1.500 7M9 16l7 .500M6 11l3 6"/>`,
  "Day's End": `<circle cx="12" cy="9" r="5"/><path d="M12 1v1.500M4 9H2.500M21.500 9H20M6 3.500l1 1M18 3.500l-1 1M3 21c2-3 3-2 4-5 1 3 3 3 5 5 1-3 3-3 4-5 1 3 4 3 5 5"/>`,
  "Ember King": `<path d="m7 7-1-5 3 2.500L12 1l3 3.500L18 2l-1 5v4l-5 3-5-3zM9.500 8.500h1M13.500 8.500h1M2 22c0-5 2-8 6-9M22 22c0-5-2-8-6-9M9 17l3 2 3-2"/>`,
  "Five Echoes": `<path d="M12 12 3 5M12 12l9-7M12 12 2 15M12 12l10 3M12 12v10M12 2v5M9.500 4 12 1.500 14.500 4M12 9l2.500 3-2.500 3-2.500-3z"/>`,
  "Falling Sky": `<path d="M12 1v15m-4-4 4 5 4-5M9 3l3-2 3 2M4 4v7m-1.500-2L4 11l1.500-2M20 4v7m-1.500-2 1.500 2 1.500-2M7 13v3M17 13v3M4 21c5-2 11-2 16 0"/>`,
  "Closing Gates": `<path d="M2 21V7c0-3 3-5 7-6v20zM22 21V7c0-3-3-5-7-6v20zM5 7v10M19 7v10M10.500 11h3M10.500 8l1.500 3-1.500 3M13.500 8 12 11l1.500 3"/>`,
  "Old Leviathan": `<path d="M3 22c-2-6 1-9 5-9s5 3 8 2 4-4 3-7l-5 1-3-4 5-3c5-1 8 3 7 8s-5 9-10 8-6-1-6 4M15 5h.500M14 9l1-1.500 1 1.200 1-1.200"/>`,
  "Return Stroke": `<path d="M20 3 9 14M20 3l-1 5M20 3l-5 1M6 13l5 5M4 20l4-4M4 9a9 9 0 0 1 6-6M4 9V4.500M4 9h4"/>`,
  "Crossfire": `<path d="m4 4 16 16M20 4 4 20M4 4v5M4 4h5M20 4v5M20 4h-5"/><circle cx="12" cy="12" r="2.500"/>`,
  "Breakwater": `<path d="M12 2 4 5v6c0 5 3.500 9 8 11 4.500-2 8-6 8-11V5zM8 11c2 0 2-1.500 4-1.500S14 11 16 11M8 14.500c2 0 2-1.500 4-1.500s2 1.500 4 1.500"/>`,
  "Horizon Break": `<path d="M20 4 8 16M20 4l-1.500 6M20 4l-6 1.500M8 16l-5 5M2 13h4M11 22v-4M4 5h7"/>`,
  // Emotes
  "emote-wave": `<path d="M8 12V5.500a1.500 1.500 0 0 1 3 0V11M11 11V4a1.500 1.500 0 0 1 3 0v7M14 11V5.500a1.500 1.500 0 0 1 3 0V14c0 5-2 8-6 8-3 0-5-2-6-4l-2-4c-.500-1.500 1.500-2.500 2.500-1L8 15v-3M20 3c1.500 1.500 2 3 2 5M3 8c0-2 .500-3.500 2-5"/>`,
  "emote-dance": `<circle cx="13" cy="4" r="2"/><path d="M12 8c-2 1-2 4-1 6l4 2-1 6M11 14l-4 3-4-1M12 8l5 2 3-4M11.500 9 7 10 5 6M19 13v5m0-5 3-1M18 18.500a1 1 0 1 0 1-.500"/>`,
  "emote-laugh": `<circle cx="12" cy="12" r="9.500"/><path d="M6.500 9.500 9 8l0 2.500M17.500 9.500 15 8v2.500M6.500 13.500h11c0 3.500-2.500 5.500-5.500 5.500s-5.500-2-5.500-5.500z"/>`,
  "emote-sit": `<circle cx="8" cy="4.500" r="2.200"/><path d="M8 8c-1 3-1 6 0 9h5l2-6 4 9M8 10l5 2M7 9l-4 8M2 21h20"/>`,
  "emote-bow": `<circle cx="5" cy="10" r="2.200"/><path d="M8 9c4-2 7-1 8 2l-1 5 1 6M15 13l4 4 1 5M10 9l-1 5-3 1M14 8l5-4M3 22h18"/>`,
  "emote-taunt": `<path d="M3 14c0-4 3-6 6-6h2V4.500a1.500 1.500 0 0 1 3 0V11M14 9a1.500 1.500 0 0 1 3 0v3M17 10.500a1.500 1.500 0 0 1 3 0V15c0 4-3 7-7 7s-6-1.500-8-4M3 14l2 4M18 2c2 .500 3.500 2 4 4M22 6l-2-.500M22 6l.500-2"/>`,
  "emote-cheer": `<circle cx="12" cy="7" r="2.500"/><path d="M12 11v6M12 11 7 8 5 3M12 11l5-3 2-5M12 17l-3 5M12 17l3 5M2 9l1.500.500M22 9l-1.500.500M12 1v1"/>`,
  "emote-point": `<path d="M2 11h5l3-3h10.500a1.500 1.500 0 0 1 0 3H14M14 11h1.500a1.500 1.500 0 0 1 0 3H14M13 14h1.500a1.500 1.500 0 0 1 0 3H12a7 7 0 0 1-5-2H2M22 4l1-1M20 4V2M23 6h1"/>`,
  // Gear
  "weapon-saber": `<path d="M21 3c-7 1-12 6-15 12l3 3c6-3 11-8 12-15zM5 13l6 6M7 17l-4 4"/>`,
  "weapon-archer": `<path d="M7 3c9 2 12 9 14 14M7 3 21 17M3 21l12-12M15 9l-4 .500M15 9l-.500 4M3 21v-4M3 21h4"/>`,
  "weapon-vanguard": `<path d="M9 5 3 7v5c0 4 2.500 7 6 9 3.500-2 6-5 6-9V7zM9 5v16M17 3l4 4-5 6"/>`,
  "weapon-lancer": `<path d="M21 3 9 15M21 3l-6 1.500-2 5 1.500 1.500 5-2zM9 15l-6 6M7 13l4 4"/>`,
  armour: `<path d="M8 3 3 6l2 5 1-.500V21h12V10.500l1 .500 2-5-5-3c-1 3-7 3-8 0zM12 9v12M6 15h12"/>`,
  charm: `<path d="M6 2c0 4 3 6 6 6s6-2 6-6M12 8v2M12 10l5 5-5 7-5-7zM7 15h10"/>`,
  marks: `<circle cx="12" cy="12" r="9"/><path d="M12 6v12M8 14c0 2.500 2 4 4 4s4-1.500 4-4M9.500 9h5"/>`,
  tokens: `<path d="M12 2 21 12l-9 10-9-10zM7.500 13c1.500 0 1.500-1.500 3-1.500s1.500 1.500 3 1.500 1.500-1.500 3-1.500"/>`,
  outfitter: `<path d="M4 9h11c0 3 2 4 5 4M4 9c0 3 2 5 5 5v4M15 14v4M6 21h12M9 18h6M9 5h7v4"/>`,
  // Markers
  objective: `<path d="m12 3 7 9-7 9-7-9z"/>`,
  shrine: `<path d="M12 2 9 8h6zM9 8v11M15 8v11M5 21h14M6 19h12"/>`,
  edge: `<path d="M2 7h12c3 0 4 2 4 5v9M2 12h9c2 0 2 1 2 3v6"/>`,
  ally: `<circle cx="12" cy="8" r="4"/><path d="M5 21c0-5 3-7 7-7s7 2 7 7"/>`,
  rally: `<path d="M6 22V3M6 4h12l-3 4 3 4H6"/>`,
  lock: `<rect x="5" y="11" width="14" height="10" rx="1"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>`,
};

export const ICONS = Object.keys(PATHS);
export function icon(name: string): string {
  return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${PATHS[name] ?? PATHS.objective}</svg>`;
}
