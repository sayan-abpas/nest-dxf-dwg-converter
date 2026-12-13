import { promises as fs } from 'fs';
import { CadFormat, CadVersion } from '../../common/enums/cad.enum';

export interface CadFileInfo {
  format: CadFormat;
  /** AutoCAD release code, e.g. AC1032. */
  release: string | null;
  version: CadVersion;
  binaryDxf: boolean;
}

const RELEASES: Record<string, CadVersion> = {
  AC1004: CadVersion.ACAD9,
  AC1006: CadVersion.ACAD10,
  AC1009: CadVersion.ACAD12,
  AC1012: CadVersion.ACAD13,
  AC1014: CadVersion.ACAD14,
  AC1015: CadVersion.ACAD2000,
  AC1018: CadVersion.ACAD2004,
  AC1021: CadVersion.ACAD2007,
  AC1024: CadVersion.ACAD2010,
  AC1027: CadVersion.ACAD2013,
  AC1032: CadVersion.ACAD2018,
};

const BINARY_DXF = 'AutoCAD Binary DXF';

/**
 * Identifies a drawing from its content (not its extension).
 * Returns null when the file is neither DWG nor DXF.
 */
export async function inspectCadFile(
  filePath: string,
): Promise<CadFileInfo | null> {
  const handle = await fs.open(filePath, 'r');
  let head: string;
  try {
    const buffer = Buffer.alloc(64 * 1024);
    const { bytesRead } = await handle.read(buffer, 0, buffer.length, 0);
    head = buffer.toString('latin1', 0, bytesRead);
  } finally {
    await handle.close();
  }

  const dwg = /^AC10\d\d/.exec(head);
  if (dwg) {
    return {
      format: CadFormat.DWG,
      release: dwg[0],
      version: RELEASES[dwg[0]] ?? CadVersion.ACAD2018,
      binaryDxf: false,
    };
  }

  const binaryDxf = head.startsWith(BINARY_DXF);
  const asciiDxf = /(^|\n)[ \t]*0[ \t]*\r?\n[ \t]*SECTION[ \t]*(\r?\n|$)/.test(
    head,
  );
  if (!binaryDxf && !asciiDxf) return null;

  const release = /\$ACADVER[^A]{1,12}(AC\d{4})/.exec(head)?.[1] ?? null;
  return {
    format: CadFormat.DXF,
    release,
    // A DXF without $ACADVER is an R12-style file.
    version: release
      ? (RELEASES[release] ?? CadVersion.ACAD2018)
      : CadVersion.ACAD12,
    binaryDxf,
  };
}
