/** AutoCAD Color Index -> 0xRRGGBB, for plotting on white paper. */
const FIXED: Record<number, number> = {
  1: 0xff0000,
  2: 0xffff00,
  3: 0x00ff00,
  4: 0x00ffff,
  5: 0x0000ff,
  6: 0xff00ff,
  7: 0x000000,
  8: 0x808080,
  9: 0xc0c0c0,
  250: 0x333333,
  251: 0x5b5b5b,
  252: 0x848484,
  253: 0xadadad,
  254: 0xd6d6d6,
  255: 0x000000,
};

const VALUES = [255, 165, 127, 76, 38];

export function aciToRgb(index: number): number {
  if (index in FIXED) return FIXED[index];
  if (index < 10 || index > 249) return 0x000000;

  // Indices 10-249: 24 hues x 5 brightness levels x full / half saturation.
  const hue = (Math.floor(index / 10) - 1) * 15;
  const value = VALUES[Math.floor((index % 10) / 2)];
  const channel = (offset: number) => {
    const k = (offset + hue / 60) % 6;
    const full = value * (1 - Math.max(0, Math.min(k, 4 - k, 1)));
    return Math.floor(index % 2 ? (full + value) / 2 : full);
  };
  return (channel(5) << 16) | (channel(3) << 8) | channel(1);
}
