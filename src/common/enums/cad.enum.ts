export enum CadFormat {
  DXF = 'dxf',
  DWG = 'dwg',
}

export enum ExportFormat {
  DXF = 'dxf',
  DWG = 'dwg',
  PDF = 'pdf',
  DWF = 'dwf',
}

export enum PaperSize {
  A4 = 'A4',
  A3 = 'A3',
  A2 = 'A2',
  A1 = 'A1',
  A0 = 'A0',
}

/** Output versions understood by the ODA File Converter. */
export enum CadVersion {
  AUTO = 'AUTO',
  ACAD9 = 'ACAD9',
  ACAD10 = 'ACAD10',
  ACAD12 = 'ACAD12',
  ACAD13 = 'ACAD13',
  ACAD14 = 'ACAD14',
  ACAD2000 = 'ACAD2000',
  ACAD2004 = 'ACAD2004',
  ACAD2007 = 'ACAD2007',
  ACAD2010 = 'ACAD2010',
  ACAD2013 = 'ACAD2013',
  ACAD2018 = 'ACAD2018',
}

export enum JobStatus {
  UPLOADED = 'UPLOADED',
  CONVERTING = 'CONVERTING',
  COMPLETED = 'COMPLETED',
  FAILED = 'FAILED',
}
