/**
 * Pre-flight check for a server: run it as the same Windows account that runs
 * the service. Usage:  npm run build && npm run check:engine
 */
const fs = require('fs');
const os = require('os');
const path = require('path');

const root = path.join(__dirname, '..');
for (const file of ['.env.production', '.env', '.env.development']) {
  const full = path.join(root, file);
  if (fs.existsSync(full)) require('dotenv').config({ path: full });
}

const dist = (p) => require(path.join(root, 'dist', p));
let failed = false;
const step = async (name, task) => {
  const started = Date.now();
  try {
    const detail = await task();
    console.log(
      `  OK    ${name}${detail ? ` - ${detail}` : ''} (${Date.now() - started} ms)`,
    );
  } catch (error) {
    failed = true;
    console.log(`  FAIL  ${name} - ${error.message}`);
  }
};

(async () => {
  console.log(
    `Node ${process.version} on ${os.platform()} as ${os.userInfo().username}`,
  );

  await step('Project is built', () => {
    if (!fs.existsSync(path.join(root, 'dist', 'main.js'))) {
      throw new Error('dist/main.js missing - run "npm run build"');
    }
    if (
      !fs.existsSync(
        path.join(root, 'dist', 'cad-render', 'workers', 'render.worker.js'),
      )
    ) {
      throw new Error('render worker missing - run "npm run build"');
    }
  });

  await step('Storage folder is writable', async () => {
    const dir = path.resolve(process.env.STORAGE_DIR || './storage');
    await fs.promises.mkdir(dir, { recursive: true });
    const probe = path.join(dir, `.probe-${process.pid}`);
    await fs.promises.writeFile(probe, 'x');
    await fs.promises.rm(probe);
    return dir;
  });

  await step('Fonts load', () => {
    const { FontLibrary } = dist('cad-render/providers/font-library');
    const fonts = new FontLibrary();
    if (!fonts.shape('Test').rings.length) throw new Error('no glyphs');
    if (!fonts.shape('\u0936\u092f\u0928').rings.length)
      throw new Error('no Hindi glyphs');
  });

  const { OdaConverterProvider } = dist(
    'cad-engine/providers/oda-converter.provider',
  );
  const engine = new OdaConverterProvider({ get: (key) => process.env[key] });

  await step('ODA File Converter is installed', () => {
    if (!engine.isAvailable())
      throw new Error('not found - install it or set ODA_CONVERTER_PATH');
  });

  if (engine.isAvailable()) {
    const work = await fs.promises.mkdtemp(
      path.join(os.tmpdir(), 'engine-check-'),
    );
    const sample = path.join(root, 'samples', 'sample-floor-plan.dxf');
    const dwg = path.join(work, 'out.dwg');
    const dxf = path.join(work, 'back.dxf');
    await step('Convert DXF to DWG', async () => {
      await engine.convert({
        inputPath: sample,
        outputPath: dwg,
        outputFormat: 'dwg',
        version: 'ACAD2018',
      });
      return `${fs.statSync(dwg).size} bytes`;
    });
    await step('Convert DWG back to DXF', async () => {
      await engine.convert({
        inputPath: dwg,
        outputPath: dxf,
        outputFormat: 'dxf',
        version: 'ACAD2018',
      });
      return `${fs.statSync(dxf).size} bytes`;
    });
    await fs.promises.rm(work, { recursive: true, force: true });
  }

  console.log(failed ? '\nNOT READY - fix the failures above.' : '\nREADY');
  process.exit(failed ? 1 : 0);
})();
