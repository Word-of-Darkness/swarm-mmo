export const GRID_UNIT = 120;
export const BG_COLOR = "#08080f";
export const GRID_COLOR = "#0e0e1e";
export const CYAN = "#00e5ff";
export const PINK = "#ff2d78";
export const NEUTRAL_COLOR = "#1a1a2e";
export const NEUTRAL_RING = "#2a2a4e";
export const TEXT_COLOR = "#c0c0d0";
export const FONT_FAMILY = "'Helvetica Neue', sans-serif";

export function radiusForLevel(level: number): number {
  return 12 + (level - 1) * 4;
}

export function capacityForLevel(level: number): number {
  return level * 10;
}

export function upgradeCost(level: number): number {
  return (level + 1) * 10;
}
