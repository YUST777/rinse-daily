// Washer skins: bought once with coins, then picked in the gear shop. Colours are sRGB hex
// for the gun's housing, side panels and trigger/rings (gun.glb materials GunShell, GunAccent,
// HiVis + Cuff); metal: a shiny metallic shell.
export const SKINS = {
  classic: { label: 'Classic', cost: 0, shell: 0x4589ed, accent: 0xf4f5f8, trim: 0x3870cc, metal: false },
  forest: { label: 'Forest', cost: 120, shell: 0x56683f, accent: 0xd8c08a, trim: 0x2f3a24, metal: false },
  candy: { label: 'Candy Cane', cost: 180, shell: 0xd42a2a, accent: 0xf7f4f0, trim: 0x2e9e4a, metal: false },
  frost: { label: 'Frost', cost: 240, shell: 0x8fd3ff, accent: 0xffffff, trim: 0x2f8fd8, metal: false },
  neon: { label: 'Neon', cost: 320, shell: 0x1d1b2e, accent: 0xff2bd6, trim: 0x39ffb0, metal: false },
  gold: { label: 'Gold Rush', cost: 500, shell: 0xe8b84a, accent: 0x2a2a2a, trim: 0x3a2a10, metal: true },
} as const;
export type SkinId = keyof typeof SKINS;
export const SKIN_IDS = Object.keys(SKINS) as SkinId[];
export const isSkin = (s: unknown): s is SkinId => typeof s === 'string' && Object.hasOwn(SKINS, s);
// Stored as a comma list; unknown ids are dropped and Classic is always owned.
export const ownedSkins = (csv: string | undefined): SkinId[] => ['classic', ...(csv ?? '').split(',').filter((s): s is SkinId => isSkin(s) && s !== 'classic')];
