/** A DXF record: parallel arrays of group codes and raw values. */
export interface DxfEntity {
  type: string;
  codes: number[];
  values: string[];
  /** VERTEX records of a POLYLINE, ATTRIB records of an INSERT. */
  children?: DxfEntity[];
}

export interface DxfLayer {
  name: string;
  color: number;
  trueColor?: number;
  off: boolean;
  frozen: boolean;
  linetype: string;
  lineweight: number;
}

export interface DxfBlock {
  name: string;
  base: [number, number, number];
  entities: DxfEntity[];
}

export interface DxfDocument {
  version: string;
  header: Map<string, string[]>;
  layers: Map<string, DxfLayer>;
  linetypes: Map<string, number[]>;
  textStyles: Map<string, { widthFactor: number }>;
  blocks: Map<string, DxfBlock>;
  entities: DxfEntity[];
}
