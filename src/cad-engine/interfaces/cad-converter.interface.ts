import { CadFormat, CadVersion } from '../../common/enums/cad.enum';

export const CAD_CONVERTER = 'CAD_CONVERTER';

export interface ConvertRequest {
  inputPath: string;
  outputPath: string;
  outputFormat: CadFormat;
  version: CadVersion;
  /** Let the engine repair invalid objects. May drop unrecoverable ones. */
  audit?: boolean;
}

/** Swap the engine (e.g. a licensed ODA SDK service) by implementing this. */
export interface CadConverter {
  isAvailable(): boolean;
  convert(request: ConvertRequest): Promise<void>;
}
