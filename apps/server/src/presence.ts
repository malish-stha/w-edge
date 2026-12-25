/**
 * Characters currently in a world room, so the same character can't be logged in
 * twice. In-process only: when the server runs as several processes this moves
 * to Colyseus presence (Redis).
 */
export const onlineCharacters = new Set<number>();

/**
 * Characters whose connection dropped and whose place is being held. Calling
 * the entry gives the place up; it resolves once they're saved and gone, so the
 * same player can sign straight back in after refreshing the page.
 */
export const heldPlaces = new Map<number, () => Promise<void>>();

/** What a player signing back in picks up again, so a refresh isn't a free heal. */
export interface Carried {
  hp: number; downTime: number; ultCharge: number;
  abilityCooldown: number; ability2Cooldown: number; exploreCooldown: number; ability5Cooldown: number; greatCooldown: number; art1Cooldown: number; art2Cooldown: number; art3Cooldown: number; classCooldown: number;
}
export const carried = new Map<number, Carried>();

