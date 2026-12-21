# DXF ⇄ DWG Converter (NestJS)

Upload a DXF or DWG drawing, preview it, convert it to the other format, verify
that nothing was lost, and download the result as DWG/DXF, PDF or DWF.

## Run it

Requirements: Node.js 20+ and the
[ODA File Converter](https://www.opendesign.com/guestfiles/oda_file_converter)
(auto-detected in its default install folder, otherwise set
`ODA_CONVERTER_PATH`).

```bash
npm install
cp .env.example .env.development   # first time only
npm run dev
```

- Web page: <http://localhost:5005>
- API docs (Swagger): <http://localhost:5005/api>
- Try it with `samples/sample-floor-plan.dxf`

| Command | Purpose |
| --- | --- |
| `npm run build` / `npm run start:prod` | Production build and run (`NODE_ENV=production` reads `.env`) |
| `npm test` | Unit tests |
| `npm run test:e2e` | API tests with real conversions (needs ODA) |
| `npm run lint` | Lint |
| `npm run check:engine` | Server pre-flight check (engine, fonts, storage) |

Settings are described in [.env.example](.env.example).

**Deploying:** see [DEPLOYMENT.md](DEPLOYMENT.md) (Windows Server). This cannot run
on serverless hosts such as Vercel: it needs the ODA program installed, a
writable disk, uploads of up to 150 MB, and one long-lived process. On Linux,
install the ODA package plus `xvfb` and set `ODA_USE_XVFB=true`.

## API

All JSON responses use the `{ success, data, error }` envelope of nest-abpas3.

| Method | Path | Purpose |
| --- | --- | --- |
| GET | `/api/conversions/capabilities` | Engine status, versions, paper sizes |
| POST | `/api/conversions` | Upload (`multipart/form-data`, field `file`) |
| POST | `/api/conversions/:id/convert` | Body: `{ "targetVersion": "AUTO", "audit": false }` |
| GET | `/api/conversions/:id` | Status and verification report |
| GET | `/api/conversions/:id/preview/source\|result` | SVG preview |
| GET | `/api/conversions/:id/export/dwg\|dxf\|pdf\|dwf` | Download (`?paper=A3&monochrome=false`) |
| DELETE | `/api/conversions/:id` | Delete the job and its files |

The direction is decided by the file's content: DXF → DWG, DWG → DXF.

## Structure

```
src/
  main.ts, app.module.ts, app.setup.ts
  common/          constants, enums, interceptors, interfaces, utils
  logger/          request logger middleware
  file-upload/     storage service (local disk)
  cad-engine/      DXF <-> DWG engine (ODA), format detection
  cad-render/      DXF reader, previews, PDF, DWF, verification (worker threads)
  conversion/      controller, service, DTOs, job repository, cleanup
public/            web page (plain HTML / CSS / JS)
```

## How "no data loss" is checked

DXF ⇄ DWG is done by the ODA engine. After every conversion the output is read
back and compared with the source: each object is matched by its handle and
checked for type, layer, coordinates, sizes, angles and text; layers, blocks and
object counts are compared too. The report says **Passed** or **Please review**
and lists what differs.

It does not compare every DXF property (for example colour overrides, extended
data or object dictionaries), so treat "Passed" as strong evidence, not as a
byte-level guarantee. Keep the original file.

Known differences that can legitimately appear:

- Non-standard group codes written by third-party software may not be kept.
- Choosing an older output version drops features that version does not have.
- "Repair errors" may remove objects that are invalid.
- Custom objects from vertical products (Civil 3D etc.) depend on ODA support.

## Previews, PDF and DWF

These are pictures of the drawing made by this project, not by AutoCAD:

- Model space only, top view. Paper-space layouts are not plotted.
- SHX and TrueType fonts are replaced by DejaVu Sans (Hindi: Noto Sans
  Devanagari), so text widths can differ slightly. `CAD_FONT_PATH` overrides.
- Images and OLE objects are not drawn; 3D solids from AutoCAD 2013+ are not
  drawn. The page lists anything it left out. The DWG/DXF still contains it.
- Plot style tables (CTB/STB) are not applied.
- DWF is written as a classic single-sheet WHIP stream (`DWF V00.30`) with
  geometry and text as vectors, without layers. It passes a syntax test against
  the published opcodes but **has not yet been opened in an Autodesk viewer**.
  Check it in your target viewer before relying on it.

## Before production

1. **ODA licence.** The free ODA File Converter is licensed as an end-user
   tool. Its community agreement restricts redistribution, and ODA lists
   web/SaaS use as a paid membership feature. Confirm the terms with ODA before
   running it as part of a public service such as ABPAS.
2. **Authentication.** The endpoints are open. Add guards and tie each job to
   its owner.
3. **Scale.** Jobs and queues live in one process; run one instance, or move
   them to a database and a job queue.

## Moving it into nest-abpas3

1. Copy `cad-engine/`, `cad-render/` and `conversion/`, plus `common/enums/cad.enum.ts`,
   the constants and the two utils. Import `ConversionModule` in `AppModule`.
2. Install `fontkit`, `dejavu-fonts-ttf`, `@fontsource/noto-sans-devanagari`.
3. Storage: abpas3 already has a `FileUploadService` (MinIO), so do not copy this
   project's one over it. Add the few methods used here under another name (the
   engine still needs local working files). Job records: re-implement
   `JobRepository` on MSSQL.
4. Download routes already contain `/export`, so the abpas3 response formatter
   passes them through. The preview route returns a `StreamableFile` too and
   must be excluded from wrapping.
5. abpas3 already applies `JwtAuthGuard` globally; add ownership checks.
