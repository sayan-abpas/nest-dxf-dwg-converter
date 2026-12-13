/** Device independent drawing shared by the SVG, PDF and DWF renderers. */
export interface StrokePrimitive {
  kind: 'stroke';
  /** Flat world coordinates: x0, y0, x1, y1, ... */
  points: number[];
  color: number;
  /** Plotted line width in millimetres, 0 = hairline. */
  lineweight: number;
  /** Width in drawing units (wide polylines). */
  worldWidth: number;
}

export interface FillPrimitive {
  kind: 'fill';
  rings: number[][];
  color: number;
  rule: 'evenodd' | 'nonzero';
}

export type Primitive = StrokePrimitive | FillPrimitive;

export interface Bounds {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

export interface Scene {
  primitives: Primitive[];
  bounds: Bounds;
  /** Entity types found in the drawing that the renderer cannot draw. */
  skipped: Record<string, number>;
  /** True when limits forced some detail to be left out of the picture. */
  truncated: boolean;
}

export interface DrawingSummary {
  release: string;
  entityCount: number;
  entitiesByType: Record<string, number>;
  layers: string[];
  blockCount: number;
}
