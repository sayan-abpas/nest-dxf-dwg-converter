# Deploying on Windows Server (step by step)

The converter runs as its own service next to ABPAS: its own port, its own
process. Merging it into the abpas3 code later is a separate step (see README).

Tested on Windows 11 with Node 24. **Not yet tested on Windows Server or as a
Windows service.** Step 8 (running the check as the service account) exists for
that reason, so do not skip it.

## 0. Before you start

- Remote desktop access to the server with an Administrator account.
- About 5 GB free disk (app, Node, ODA, and working files for large drawings).
- At least 4 GB free RAM. One 92 MB drawing needs about 1 GB while being read.
- Decide the port (default `5005`) and the data folder (example: `D:\converter-data`).
- The latest code must be pushed to GitHub (the server clones from there), or
  you copy the project folder to the server some other way.

## 1. Install Node.js (LTS)

1. Download the Windows installer (`.msi`, 64-bit) from <https://nodejs.org/en/download>.
   Choose the **LTS** version (20 or newer).
2. Run it with the default options.
3. Open a **new** PowerShell window and check:

```powershell
node -v
npm -v
```

## 2. Install Git

1. Download from <https://git-scm.com/download/win> and install with defaults.
2. New PowerShell window: `git --version`.

(Skip this if you copy the project folder by hand. You then update by copying again.)

## 3. Install ODA File Converter (the DXF/DWG engine)

1. Open the official page: <https://www.opendesign.com/guestfiles/oda_file_converter>
2. Download the **Windows x64 MSI** (a file named like
   `ODAFileConverter_QT6_vc16_amd64dll.msi`). The site may ask you to register
   or accept its terms first.
3. Run the MSI as Administrator with the default folder.
4. Check the file exists (the folder name contains the version):

```powershell
dir "C:\Program Files\ODA\*\ODAFileConverter.exe"
```

5. Start `ODAFileConverter.exe` once from the Start menu, accept any prompt it
   shows, then close it. (Done so a first-run dialog cannot block the service.)

The app finds it automatically in `C:\Program Files\ODA`. If you install it
elsewhere, set `ODA_CONVERTER_PATH` in step 5.

> Licence: this is ODA's free end-user tool. Before other people use it through
> a service, confirm with Open Design Alliance that this use is allowed
> (<https://www.opendesign.com>, "Membership").

## 4. Get the code

```powershell
mkdir D:\apps
cd D:\apps
git clone https://github.com/sayan-abpas/nest-dxf-dwg-converter.git dxf-dwg-converter
cd dxf-dwg-converter
```

If the repository is private, Git asks you to sign in (use a personal access
token as the password).

## 5. Configure

```powershell
mkdir D:\converter-data
copy .env.example .env.production
notepad .env.production
```

Set these values (keep the others as they are):

```ini
NODE_ENV=production
PORT=5005
HOST=127.0.0.1
STORAGE_DIR=D:\converter-data
MAX_FILE_SIZE_MB=150
TRUST_PROXY=false
```

| Setting | Meaning |
| --- | --- |
| `HOST=127.0.0.1` | Only this server can reach it. Use `0.0.0.0` to open it to the network (see step 10 first). |
| `STORAGE_DIR` | Uploads and converted files. Deleted automatically after `JOB_TTL_HOURS` (24). |
| `ODA_CONVERTER_PATH` | Only if ODA is not in the default folder. |
| `TRUST_PROXY=true` | Only when IIS or nginx sits in front. |

## 6. Install, build, check

```powershell
npm ci
npm run build
npm run check:engine
```

`check:engine` must end with **READY**. It tests the build, the data folder,
fonts, and a real DXF to DWG and back conversion. Fix anything marked `FAIL`
before going on (see Troubleshooting).

## 7. Try it by hand

```powershell
npm run start:prod
```

Open `http://localhost:5005/` in the server's browser, upload
`samples\sample-floor-plan.dxf`, convert it, and download the DWG, PDF and DWF.
Stop it with `Ctrl+C`.

## 8. Run it as a Windows service

Use the method ABPAS already uses if there is one. Otherwise use NSSM.

1. Download NSSM from <https://nssm.cc/download> (the zip; use `win64\nssm.exe`)
   and copy `nssm.exe` to `C:\Windows\System32`.
   (NSSM is old but still widely used. PM2 is an alternative: `ecosystem.config.js`
   is included.)
2. In an **Administrator** PowerShell:

```powershell
mkdir D:\converter-data\logs
nssm install DxfDwgConverter "C:\Program Files\nodejs\node.exe" "dist\main.js"
nssm set DxfDwgConverter AppDirectory D:\apps\dxf-dwg-converter
nssm set DxfDwgConverter AppEnvironmentExtra NODE_ENV=production
nssm set DxfDwgConverter AppStdout D:\converter-data\logs\service.log
nssm set DxfDwgConverter AppStderr D:\converter-data\logs\service.log
nssm set DxfDwgConverter AppRotateFiles 1
nssm set DxfDwgConverter AppRotateBytes 10485760
nssm set DxfDwgConverter Start SERVICE_AUTO_START
```

3. **Run the service as a normal user account**, not `LocalSystem`. The ODA
   engine is a desktop program and tends to fail without a user profile. Use a
   dedicated account (for example `.\svc-converter`) with:
   - read access to `D:\apps\dxf-dwg-converter`
   - modify access to `D:\converter-data`
   - "Log on as a service" right

```powershell
nssm set DxfDwgConverter ObjectName ".\svc-converter" "ThePassword"
```

4. **Run the check as that same account** (this is the important test):

```powershell
runas /user:.\svc-converter "cmd /k cd /d D:\apps\dxf-dwg-converter && npm run check:engine"
```

   It must end with READY. If it passes as you but fails as the service
   account, send me the output.

5. Start it and watch the log:

```powershell
nssm start DxfDwgConverter
Get-Content D:\converter-data\logs\service.log -Tail 20
```

   You should see `Application is running on: http://127.0.0.1:5005`.

Run exactly **one** instance. Job locks and work queues live inside the process.

## 9. Windows Firewall

Only needed if users open the port directly (`HOST=0.0.0.0`):

```powershell
New-NetFirewallRule -DisplayName "DXF DWG Converter" -Direction Inbound -Protocol TCP -LocalPort 5005 -Action Allow
```

## 10. Security: read this

**The service has no login.** Anyone who can reach the port can upload and
download files. So:

- Keep `HOST=127.0.0.1` and put something in front that checks who the user is
  (ABPAS itself, or a reverse proxy with authentication), or
- Restrict the firewall rule to your internal network (`-RemoteAddress`).
- Do not expose it to the internet as it is.

### Optional: IIS in front

Needs the URL Rewrite and Application Request Routing modules. Then:

- Request filtering, `maxAllowedContentLength` = `157286400` (150 MB; the IIS
  default of about 30 MB makes large uploads fail with 404.13).
- ARR proxy timeout = 300 seconds.
- Set `TRUST_PROXY=true` in `.env.production`.

## 11. Update to a new version

```powershell
cd D:\apps\dxf-dwg-converter
git pull
npm ci
npm run build
nssm restart DxfDwgConverter
```

## 12. Troubleshooting

| Symptom | Likely cause and fix |
| --- | --- |
| `check:engine`: "ODA File Converter is installed" fails | Not installed, or not in `C:\Program Files\ODA`. Install it, or set `ODA_CONVERTER_PATH` to the full path of `ODAFileConverter.exe`. |
| Engine converts for you but not for the service account | Service account lacks a profile or rights. Run the service as a normal user (step 8.3), make sure that user can read the ODA folder and write `STORAGE_DIR` and its own TEMP folder. |
| Service starts then stops immediately | Read `service.log`. Usually the folder in `STORAGE_DIR` does not exist or is not writable, or the project was not built (`npm run build`). |
| Page says "Conversion engine not installed" | The service cannot see ODA. Same as above. |
| Upload fails for big files | `MAX_FILE_SIZE_MB` too small, or IIS limit (step 10). |
| "Convert the drawing first" / 409 | Download requested before conversion finished. Convert first. |
| Conversion "timed out" | Raise `ODA_TIMEOUT_MS` (default 300000 = 5 minutes). |
| "too large to process" | Raise `RENDER_WORKER_MEMORY_MB` (default 4096) and make sure the server has the RAM. |
| Disk filling up | Lower `JOB_TTL_HOURS`. Old jobs are removed hourly. |
| Port already in use | Change `PORT` in `.env.production` and restart the service. |

## 13. Backup

Nothing needs backing up: uploads and results are temporary by design. Keep the
`.env.production` file somewhere safe.
