import { promises as fs } from 'fs';
import * as os from 'os';
import * as path from 'path';
import { CadFormat, CadVersion } from '../../common/enums/cad.enum';
import { inspectCadFile } from './cad-file.util';

describe('inspectCadFile', () => {
  let dir: string;
  beforeAll(async () => {
    dir = await fs.mkdtemp(path.join(os.tmpdir(), 'cad-test-'));
  });
  afterAll(() => fs.rm(dir, { recursive: true, force: true }));

  const inspect = async (content: string) => {
    const file = path.join(dir, 'file');
    await fs.writeFile(file, content, 'latin1');
    return inspectCadFile(file);
  };

  it('recognises DWG and DXF by content', async () => {
    expect(await inspect('AC1032\0\0')).toMatchObject({
      format: CadFormat.DWG,
      version: CadVersion.ACAD2018,
    });
    expect(
      await inspect(
        '  0\r\nSECTION\r\n  2\r\nHEADER\r\n  9\r\n$ACADVER\r\n  1\r\nAC1015\r\n',
      ),
    ).toMatchObject({ format: CadFormat.DXF, version: CadVersion.ACAD2000 });
  });

  it('rejects other files', async () => {
    expect(await inspect('%PDF-1.7 not a drawing')).toBeNull();
  });
});
