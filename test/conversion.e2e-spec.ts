/**
 * Full API flow against the real conversion engine. Runs on the built output
 * (worker threads need the compiled files): `npm run test:e2e` builds first.
 */
import { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import { promises as fs } from 'fs';
import * as os from 'os';
import * as path from 'path';
import request from 'supertest';

const sample = path.join(__dirname, '..', 'samples', 'sample-floor-plan.dxf');

/** supertest helper: collect a binary body. */
const binary = (res: any, done: (e: Error, body: Buffer) => void) => {
  const chunks: Buffer[] = [];
  res.on('data', (c: Buffer) => chunks.push(c));
  res.on('end', () => done(null, Buffer.concat(chunks)));
};

describe('Conversion API', () => {
  let app: NestExpressApplication;
  let storage: string;
  let dwg: Buffer;

  const server = () => request(app.getHttpServer());

  beforeAll(async () => {
    storage = await fs.mkdtemp(path.join(os.tmpdir(), 'converter-e2e-'));
    process.env.STORAGE_DIR = storage;
    // Loaded late so the settings above apply.
    /* eslint-disable @typescript-eslint/no-require-imports */
    const { AppModule } = require('../dist/app.module');
    const { setupApp } = require('../dist/app.setup');
    /* eslint-enable @typescript-eslint/no-require-imports */
    const module = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = module.createNestApplication<NestExpressApplication>();
    setupApp(app);
    await app.init();
  });

  afterAll(async () => {
    await app?.close();
    await fs.rm(storage, { recursive: true, force: true });
  });

  const convert = async (name: string, content: Buffer) => {
    const upload = await server()
      .post('/api/conversions')
      .attach('file', content, name)
      .expect(201);
    const done = await server()
      .post(`/api/conversions/${upload.body.data.id}/convert`)
      .send({})
      .expect(200);
    return done.body.data;
  };

  const download = async (id: string, format: string) =>
    (
      await server()
        .get(`/api/conversions/${id}/export/${format}`)
        .buffer(true)
        .parse(binary)
        .expect(200)
    ).body as Buffer;

  it('converts DXF to DWG without losing anything', async () => {
    const job = await convert('plan.dxf', await fs.readFile(sample));
    expect(job.targetFormat).toBe('dwg');
    expect(job.verification.verdict).toBe('PASSED');

    dwg = await download(job.id, 'dwg');
    expect(dwg.toString('latin1', 0, 6)).toBe('AC1032');
    const pdf = await download(job.id, 'pdf');
    expect(pdf.toString('latin1', 0, 5)).toBe('%PDF-');
    const dwf = await download(job.id, 'dwf');
    expect(dwf.toString('latin1', 0, 6)).toBe('(DWF V');

    for (const side of ['source', 'result']) {
      await server()
        .get(`/api/conversions/${job.id}/preview/${side}`)
        .expect('Content-Type', /svg/)
        .expect(200);
    }
    await server().delete(`/api/conversions/${job.id}`).expect(200);
    await server().get(`/api/conversions/${job.id}`).expect(404);
  });

  it('converts DWG back to DXF', async () => {
    const job = await convert('plan.dwg', dwg);
    expect(job.targetFormat).toBe('dxf');
    expect(job.verification.verdict).toBe('PASSED');
    expect((await download(job.id, 'dxf')).toString('latin1')).toContain(
      'SECTION',
    );
  });

  it('rejects files that are not drawings', async () => {
    const res = await server()
      .post('/api/conversions')
      .attach('file', Buffer.from('hello'), 'bad.dxf')
      .expect(400);
    expect(res.body).toMatchObject({ success: false, data: null });
  });

  it('refuses downloads before conversion', async () => {
    const upload = await server()
      .post('/api/conversions')
      .attach('file', await fs.readFile(sample), 'plan.dxf')
      .expect(201);
    await server()
      .get(`/api/conversions/${upload.body.data.id}/export/pdf`)
      .expect(409);
  });
});
