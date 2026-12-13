const API = 'api/conversions';
const $ = (id) => document.getElementById(id);

const VERSION_LABELS = {
  AUTO: 'Same as source (recommended)',
  ACAD9: 'AutoCAD R9',
  ACAD10: 'AutoCAD R10',
  ACAD12: 'AutoCAD R12',
  ACAD13: 'AutoCAD R13',
  ACAD14: 'AutoCAD R14',
  ACAD2000: 'AutoCAD 2000',
  ACAD2004: 'AutoCAD 2004',
  ACAD2007: 'AutoCAD 2007',
  ACAD2010: 'AutoCAD 2010',
  ACAD2013: 'AutoCAD 2013',
  ACAD2018: 'AutoCAD 2018',
};

let job = null;

// ------------------------------------------------------------------ helpers

function showError(message) {
  $('error').hidden = !message;
  $('error').textContent = message
    ? [].concat(message).join(', ')
    : '';
  if (message) $('error').scrollIntoView({ block: 'nearest' });
}

function busy(text) {
  $('busy').hidden = !text;
  $('busy-text').textContent = text || '';
}

/** Calls the API and unwraps the { success, data, error } envelope. */
async function api(url, options) {
  const response = await fetch(url, options);
  const body = await response.json().catch(() => null);
  if (!body?.success) {
    throw new Error(body?.error?.message || `Request failed (${response.status})`);
  }
  return body.data;
}

async function run(text, task) {
  showError();
  busy(text);
  try {
    await task();
  } catch (error) {
    showError(error.message);
  } finally {
    busy();
  }
}

const versionName = (version) =>
  VERSION_LABELS[version]?.replace(' (recommended)', '') ?? version;

const formatSize = (bytes) =>
  bytes > 1048576
    ? `${(bytes / 1048576).toFixed(1)} MB`
    : `${Math.max(1, Math.round(bytes / 1024))} KB`;

function setStep(current) {
  const order = ['upload', 'convert', 'download'];
  order.forEach((name, i) => {
    const item = $(`step-${name}`);
    item.classList.toggle('current', name === current);
    item.classList.toggle('done', i < order.indexOf(current));
  });
}

async function loadPreview(side) {
  const response = await fetch(`${API}/${job.id}/preview/${side}`);
  if (!response.ok) throw new Error('The preview could not be loaded.');
  Viewer.show($(`${side}-view`), await response.text());
}

// ------------------------------------------------------------------- upload

function upload(file) {
  if (!file) return;
  if (!/\.(dxf|dwg)$/i.test(file.name)) {
    showError('Please choose a .dxf or .dwg file.');
    return;
  }
  showError();
  $('upload-progress').hidden = false;
  $('upload-bar').value = 0;
  $('upload-label').textContent = 'Uploading…';

  const form = new FormData();
  form.append('file', file);

  // XMLHttpRequest rather than fetch: it reports upload progress.
  const request = new XMLHttpRequest();
  request.open('POST', API);
  request.responseType = 'json';
  request.upload.onprogress = (event) => {
    if (!event.lengthComputable) return;
    const percent = Math.round((event.loaded / event.total) * 100);
    $('upload-bar').value = percent;
    if (percent === 100) $('upload-label').textContent = 'Reading drawing…';
  };
  const finish = () => {
    $('upload-progress').hidden = true;
    $('file-input').value = '';
  };
  request.onerror = () => {
    finish();
    showError('Upload failed. Is the server running?');
  };
  request.onload = () => {
    finish();
    const body = request.response;
    if (!body?.success) {
      showError(body?.error?.message || `Upload failed (${request.status})`);
      return;
    }
    job = body.data;
    run('Loading preview…', showUploaded);
  };
  request.send(form);
}

async function showUploaded() {
  const { summary } = job.source;
  const from = job.sourceFormat.toUpperCase();
  const to = job.targetFormat.toUpperCase();

  $('upload-card').hidden = true;
  $('job-card').hidden = false;
  $('preview-card').hidden = false;
  $('file-name').textContent = job.originalName;
  $('file-facts').textContent = [
    `${from} · ${versionName(job.sourceVersion)}`,
    formatSize(job.size),
    `${summary.entityCount.toLocaleString()} objects`,
    `${summary.layers.length} layers`,
    `${summary.blockCount} blocks`,
  ].join(' · ');
  $('convert').textContent = `Convert ${from} → ${to}`;
  $('source-caption').textContent = `Source (${from})`;
  setStep('convert');
  showPreviewWarning(job.source);
  await loadPreview('source');
  Viewer.fit();
}

function showPreviewWarning(preview) {
  const missing = Object.entries(preview.notDrawn)
    .map(([type, count]) => `${count} × ${type}`)
    .join(', ');
  const parts = [];
  if (missing) {
    parts.push(
      `Not drawn in previews, PDF and DWF (still kept in the DWG/DXF): ${missing}.`,
    );
  }
  if (preview.truncated) {
    parts.push('This drawing is very large; the picture is partial.');
  }
  $('preview-warning').hidden = !parts.length;
  $('preview-warning').textContent = parts.join(' ');
}

// ------------------------------------------------------------------ convert

function clearResult() {
  $('result-figure').hidden = true;
  $('report-card').hidden = true;
  $('download-card').hidden = true;
  Viewer.clear($('result-view'));
}

function convert() {
  clearResult();
  run('Converting and verifying…', async () => {
    job = await api(`${API}/${job.id}/convert`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        targetVersion: $('version').value,
        audit: $('audit').checked,
      }),
    });

    const to = job.targetFormat.toUpperCase();
    $('result-caption').textContent =
      `Converted (${to}, ${versionName(job.outputVersion)}, ${formatSize(job.outputSize)})`;
    $('result-figure').hidden = false;
    showReport(job.verification);
    $('download-cad').textContent = `Download ${to}`;
    $('download-card').hidden = false;
    setStep('download');
    showPreviewWarning(job.result);
    await loadPreview('result');
    Viewer.fit();
  });
}

function showReport(report) {
  const passed = report.verdict === 'PASSED';
  $('report-card').hidden = false;
  $('verdict').textContent = passed ? '✓ Passed' : '⚠ Please review';
  $('verdict').className = `pill ${passed ? 'ok' : 'warn'}`;

  const lines = [
    `${report.identical.toLocaleString()} of ${report.checked.toLocaleString()} objects are identical after conversion`,
    `${report.changed} changed`,
    `${report.missing} missing`,
    `layers ${report.layers.source} → ${report.layers.result}`,
    `blocks ${report.blocks.source} → ${report.blocks.result}`,
  ];
  $('report-summary').textContent = `${lines.join(' · ')}.`;

  const items = [
    ...report.differences.map(
      (d) => `${d.type} (handle ${d.handle}): ${d.reason}`,
    ),
    ...report.layers.missing.map((name) => `Layer missing: ${name}`),
    ...report.blocks.missing.map((name) => `Block missing: ${name}`),
    ...report.notes,
  ];
  $('report-differences').replaceChildren(
    ...items.map((text) => {
      const item = document.createElement('li');
      item.textContent = text;
      return item;
    }),
  );

  $('report-types').replaceChildren(
    ...report.byType.map((row) => {
      const tr = document.createElement('tr');
      for (const value of [row.type, row.source, row.result]) {
        const td = document.createElement('td');
        td.textContent = value;
        tr.append(td);
      }
      return tr;
    }),
  );
}

// ----------------------------------------------------------------- download

function download(format) {
  const label = format.toUpperCase();
  run(`Preparing ${label}…`, async () => {
    const query = new URLSearchParams({
      paper: $('paper').value,
      monochrome: String($('monochrome').checked),
    });
    const response = await fetch(`${API}/${job.id}/export/${format}?${query}`);
    if (!response.ok) {
      const body = await response.json().catch(() => null);
      throw new Error(body?.error?.message || `${label} export failed.`);
    }
    const link = document.createElement('a');
    link.href = URL.createObjectURL(await response.blob());
    link.download = `${job.name}.${format}`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 60_000);
  });
}

// -------------------------------------------------------------------- setup

function reset() {
  if (job) fetch(`${API}/${job.id}`, { method: 'DELETE' }).catch(() => {});
  job = null;
  clearResult();
  Viewer.clear($('source-view'));
  $('job-card').hidden = true;
  $('preview-card').hidden = true;
  $('upload-card').hidden = false;
  $('version').value = 'AUTO';
  $('audit').checked = false;
  showError();
  setStep('upload');
}

async function init() {
  const info = await api(`${API}/capabilities`);
  $('engine').textContent = info.engineAvailable
    ? 'Engine ready'
    : 'Conversion engine not installed';
  $('engine').className = `pill ${info.engineAvailable ? 'ok' : 'bad'}`;
  $('version').replaceChildren(
    ...info.versions.map((v) => new Option(VERSION_LABELS[v] ?? v, v)),
  );
  $('paper').replaceChildren(
    ...info.paperSizes.map((p) => new Option(p, p, p === 'A3', p === 'A3')),
  );
}

const dropzone = $('dropzone');
for (const name of ['dragenter', 'dragover']) {
  dropzone.addEventListener(name, (event) => {
    event.preventDefault();
    dropzone.classList.add('over');
  });
}
for (const name of ['dragleave', 'drop']) {
  dropzone.addEventListener(name, (event) => {
    event.preventDefault();
    dropzone.classList.remove('over');
  });
}
dropzone.addEventListener('drop', (e) => upload(e.dataTransfer.files[0]));
// Dropping next to the zone must not navigate away.
for (const name of ['dragover', 'drop']) {
  window.addEventListener(name, (event) => event.preventDefault());
}
$('file-input').addEventListener('change', (e) => upload(e.target.files[0]));
$('convert').addEventListener('click', convert);
$('reset').addEventListener('click', reset);
$('download-cad').addEventListener('click', () => download(job.targetFormat));
$('download-pdf').addEventListener('click', () => download('pdf'));
$('download-dwf').addEventListener('click', () => download('dwf'));
$('zoom-in').addEventListener('click', () => Viewer.zoom(1 / 1.4));
$('zoom-out').addEventListener('click', () => Viewer.zoom(1.4));
$('zoom-fit').addEventListener('click', () => Viewer.fit());
Viewer.attach($('source-view'));
Viewer.attach($('result-view'));

init().catch(() => showError('The server is not reachable.'));
