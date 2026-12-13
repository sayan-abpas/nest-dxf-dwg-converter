import * as fontkit from 'fontkit';

interface LoadedFont {
  font: any;
  /** Glyph id -> closed contours in font units. */
  cache: Map<number, number[][]>;
}

export interface TextShape {
  rings: number[][];
  /** Total advance, in cap-height units. */
  width: number;
}

/**
 * Turns text into vector outlines so that preview, PDF and DWF look identical
 * and do not depend on fonts installed on the viewer's machine.
 * DejaVu covers Latin/Greek/Cyrillic and CAD symbols, Noto covers Hindi.
 */
export class FontLibrary {
  private readonly fonts: LoadedFont[];

  constructor(primaryFontPath = process.env.CAD_FONT_PATH) {
    const paths = [
      primaryFontPath,
      require.resolve('dejavu-fonts-ttf/ttf/DejaVuSans.ttf'),
      require.resolve('@fontsource/noto-sans-devanagari/files/noto-sans-devanagari-devanagari-400-normal.woff'),
    ].filter(Boolean);
    this.fonts = paths.map((p) => ({
      font: fontkit.openSync(p),
      cache: new Map(),
    }));
  }

  /** Outlines of one line of text, baseline at 0, cap height = 1. */
  shape(text: string): TextShape {
    const rings: number[][] = [];
    let penX = 0;

    for (const run of this.runs(text)) {
      const { font } = run.loaded;
      const unit = 1 / (font.capHeight || font.unitsPerEm * 0.7);
      const layout = font.layout(run.text);
      layout.glyphs.forEach((g: any, i: number) => {
        const position = layout.positions[i];
        const ox = penX + position.xOffset * unit;
        const oy = position.yOffset * unit;
        for (const ring of this.glyph(run.loaded, g)) {
          const out = new Array<number>(ring.length);
          for (let k = 0; k < ring.length; k += 2) {
            out[k] = ox + ring[k] * unit;
            out[k + 1] = oy + ring[k + 1] * unit;
          }
          rings.push(out);
        }
        penX += position.xAdvance * unit;
      });
    }
    return { rings, width: penX };
  }

  private runs(text: string) {
    const runs: { loaded: LoadedFont; text: string }[] = [];
    for (const char of text) {
      const code = char.codePointAt(0);
      const last = runs[runs.length - 1];
      // Spaces and joiners stay with the current run to keep shaping intact.
      const keep =
        last &&
        (code === 32 || code === 0x200c || code === 0x200d) &&
        last.loaded.font.hasGlyphForCodePoint(code);
      const loaded = keep
        ? last.loaded
        : (this.fonts.find((f) => f.font.hasGlyphForCodePoint(code)) ??
          this.fonts[0]);
      if (last && last.loaded === loaded) last.text += char;
      else runs.push({ loaded, text: char });
    }
    return runs;
  }

  private glyph(loaded: LoadedFont, source: any): number[][] {
    let rings = loaded.cache.get(source.id);
    if (rings) return rings;

    rings = [];
    let ring: number[] = [];
    let x = 0;
    let y = 0;
    const close = () => {
      if (ring.length >= 6) rings.push(ring);
      ring = [];
    };

    for (const { command, args } of source.path.commands) {
      if (command === 'moveTo') {
        close();
        [x, y] = args;
        ring.push(x, y);
      } else if (command === 'lineTo') {
        [x, y] = args;
        ring.push(x, y);
      } else if (command === 'quadraticCurveTo') {
        const [cx, cy, ex, ey] = args;
        for (let i = 1; i <= 3; i++) {
          const t = i / 3;
          const u = 1 - t;
          ring.push(
            u * u * x + 2 * u * t * cx + t * t * ex,
            u * u * y + 2 * u * t * cy + t * t * ey,
          );
        }
        [x, y] = [ex, ey];
      } else if (command === 'bezierCurveTo') {
        const [ax, ay, bx, by, ex, ey] = args;
        for (let i = 1; i <= 4; i++) {
          const t = i / 4;
          const u = 1 - t;
          const a = u * u * u;
          const b = 3 * u * u * t;
          const c = 3 * u * t * t;
          const d = t * t * t;
          ring.push(
            a * x + b * ax + c * bx + d * ex,
            a * y + b * ay + c * by + d * ey,
          );
        }
        [x, y] = [ex, ey];
      } else if (command === 'closePath') close();
    }
    close();

    loaded.cache.set(source.id, rings);
    return rings;
  }
}
