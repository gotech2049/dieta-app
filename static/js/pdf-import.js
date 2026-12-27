// Import przepisów: odczyt PDF (pdf.js), OCR stron-skanów (Tesseract), skanowanie folderu app/data/pdf i pliki JSON.
// Odczyt tekstu jest w recipe-import.js, przegląd i zapis przepisów - w edytorze (recipe-editor.js).

const PDF_VENDOR_DIR = 'static/vendor/pdfjs/';
const OCR_VENDOR_DIR = 'static/vendor/tesseract/';
const OCR_MIN_TEXT_CHARS = 20;
const OCR_RENDER_WIDTH = 2000;
const OCR_FILE_PROTOCOL_MESSAGE = 'Strony bez tekstu (skan) wymagają OCR, który działa tylko po uruchomieniu planera przez serwer: python -m http.server 8000 --bind 127.0.0.1 i adres http://localhost:8000/app/app-recipes.html.';
const PDF_DIR = 'pdf';
const PDF_SCAN_STORAGE_KEY = 'planner_premium_pdf_scan_v1';

const loadedScripts = new Map();
let ocrWorkerPromise = null;
let ocrProgress = null;
let pdfImportBusy = false;
let pdfScanPending = null;

function loadScriptOnce(src) {
  if (!loadedScripts.has(src)) {
    loadedScripts.set(src, new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = src;
      script.onload = resolve;
      script.onerror = () => {
        loadedScripts.delete(src);
        script.remove();
        reject(new Error(`Nie udało się wczytać ${src}`));
      };
      document.head.appendChild(script);
    }));
  }
  return loadedScripts.get(src);
}

function absoluteUrl(path) {
  return new URL(path, location.href).href;
}

function setPdfImportStatus(text) {
  document.getElementById('pdf-import-status').textContent = text;
}

async function loadPdfJs() {
  await loadScriptOnce(`${PDF_VENDOR_DIR}pdf.min.js`);
  // Z pliku (file://) przeglądarka nie uruchomi Web Workera - wtedy pdf.js pracuje w głównym wątku.
  if (location.protocol === 'file:') await loadScriptOnce(`${PDF_VENDOR_DIR}pdf.worker.min.js`);
  window.pdfjsLib.GlobalWorkerOptions.workerSrc = absoluteUrl(`${PDF_VENDOR_DIR}pdf.worker.min.js`);
  return window.pdfjsLib;
}

function getOcrWorker() {
  if (location.protocol === 'file:') return Promise.reject(new Error(OCR_FILE_PROTOCOL_MESSAGE));
  if (!ocrWorkerPromise) {
    ocrWorkerPromise = (async () => {
      await loadScriptOnce(`${OCR_VENDOR_DIR}tesseract.min.js`);
      return window.Tesseract.createWorker('pol', 1, {
        workerPath: absoluteUrl(`${OCR_VENDOR_DIR}worker.min.js`),
        corePath: absoluteUrl(`${OCR_VENDOR_DIR}core`),
        langPath: absoluteUrl(`${OCR_VENDOR_DIR}lang`),
        gzip: true,
        logger: message => ocrProgress?.(message)
      });
    })().catch(error => {
      ocrWorkerPromise = null;
      throw error;
    });
  }
  return ocrWorkerPromise;
}

async function stopOcrWorker() {
  const pending = ocrWorkerPromise;
  ocrWorkerPromise = null;
  if (!pending) return;
  try {
    await (await pending).terminate();
  } catch {
    // Worker nie wystartował - nie ma czego zamykać.
  }
}

async function ocrPdfPage(page, pageNumber, report) {
  const base = page.getViewport({ scale: 1 });
  const viewport = page.getViewport({ scale: Math.min(4, OCR_RENDER_WIDTH / base.width) });
  const canvas = document.createElement('canvas');
  canvas.width = Math.ceil(viewport.width);
  canvas.height = Math.ceil(viewport.height);
  const context = canvas.getContext('2d');
  context.fillStyle = '#ffffff';
  context.fillRect(0, 0, canvas.width, canvas.height);
  await page.render({ canvasContext: context, viewport }).promise;

  const worker = await getOcrWorker();
  ocrProgress = message => {
    if (message.status === 'recognizing text') report(`OCR strony ${pageNumber}: ${Math.round((message.progress || 0) * 100)}%…`);
    else if (message.status) report(`OCR: przygotowanie (${message.status})…`);
  };
  try {
    const { data } = await worker.recognize(canvas);
    const lines = data.lines?.length
      ? data.lines.map(line => ({ text: line.text, size: line.bbox ? line.bbox.y1 - line.bbox.y0 : 0, confidence: line.confidence }))
      : String(data.text || '').split('\n').map(text => ({ text, size: 0, confidence: data.confidence }));
    return lines.map(line => ({ ...line, page: pageNumber, ocr: true }));
  } finally {
    ocrProgress = null;
    canvas.width = 0;
    canvas.height = 0;
  }
}

async function readPdfFile(file, report) {
  const pdfjsLib = await loadPdfJs();
  const pdf = await pdfjsLib.getDocument({ data: new Uint8Array(await file.arrayBuffer()), isEvalSupported: false }).promise;
  const pages = [];
  let ocrPages = 0;
  let ocrError = '';
  try {
    for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber++) {
      report(`${file.name}: strona ${pageNumber} z ${pdf.numPages}…`);
      const page = await pdf.getPage(pageNumber);
      const content = await page.getTextContent();
      const items = content.items.map(item => ({
        str: item.str,
        x: item.transform[4],
        y: item.transform[5],
        width: item.width,
        height: item.height || Math.hypot(item.transform[2], item.transform[3]),
        eol: item.hasEOL
      }));
      let lines = buildTextLines(items, pageNumber);
      if (lines.map(line => line.text).join('').replace(/\s/g, '').length < OCR_MIN_TEXT_CHARS && !ocrError) {
        try {
          lines = await ocrPdfPage(page, pageNumber, report);
          ocrPages++;
        } catch (error) {
          ocrError = error?.message === OCR_FILE_PROTOCOL_MESSAGE ? error.message : 'Nie udało się uruchomić OCR dla stron bez tekstu.';
        }
      }
      pages.push(lines);
      page.cleanup();
    }
  } finally {
    await pdf.destroy();
  }
  return { lines: cleanPdfLines(pages), pageCount: pages.length, ocrPages, ocrError };
}

// scan - skanowanie folderu app/data/pdf ({ state, time }); po imporcie zapisuje listę odczytanych plików.
async function startPdfImport(files, scan = null) {
  const buttons = ['pdf-import-btn', 'pdf-scan-btn', 'json-import-btn'].map(id => document.getElementById(id));
  const drafts = [];
  const notes = [];
  const fileResults = [];
  let repeated = 0;
  pdfImportBusy = true;
  buttons.forEach(button => { button.disabled = true; });
  setPdfImportStatus('Wczytywanie czytnika PDF…');
  try {
    for (const file of files) {
      const fileResult = { file, firstIndex: drafts.length, count: 0, failed: false };
      fileResults.push(fileResult);
      try {
        const result = await readPdfFile(file, setPdfImportStatus);
        // Ten sam przepis bywa w kilku jadłospisach (albo kilka razy w jednym) - pokazujemy go tylko raz.
        const parsed = parseRecipesFromLines(result.lines);
        const found = parsed
          .filter((draft, index) => !drafts.some(existing => sameRecipeName(existing, draft))
            && parsed.findIndex(other => sameRecipeName(other, draft)) === index)
          .map(draft => ({ ...draft, meta: { ...draft.meta, fileName: file.name, pageCount: result.pageCount } }));
        repeated += parsed.length - found.length;
        if (!parsed.length) notes.push(`${file.name}: nie znaleziono przepisu.${result.ocrError ? ` ${result.ocrError}` : ''}`);
        else if (result.ocrError) notes.push(`${file.name}: pominięto strony bez tekstu. ${result.ocrError}`);
        // Plik z pominiętymi stronami (OCR niedostępny) zostanie odczytany ponownie przy następnym skanowaniu.
        fileResult.failed = Boolean(result.ocrError);
        fileResult.count = found.length;
        drafts.push(...found);
      } catch (error) {
        const reason = error?.name === 'PasswordException' ? ' (plik jest zabezpieczony hasłem)' : error?.name === 'InvalidPDFException' ? ' (to nie jest poprawny plik PDF)' : '';
        notes.push(`${file.name}: nie udało się odczytać pliku${reason}.`);
        fileResult.failed = true;
      }
    }
  } finally {
    await stopOcrWorker();
    buttons.forEach(button => { button.disabled = false; });
    pdfImportBusy = false;
  }
  if (scan) scan.results = fileResults;
  if (repeated) notes.push(`Pominięto powtórzone przepisy: ${repeated}.`);

  if (!drafts.length) {
    const text = notes.join(' ') || 'Nie znaleziono przepisów w PDF.';
    setPdfImportStatus(text);
    if (scan) setPdfImportStatus(`${text} ${savePdfScan(scan, 0)}`);
    return;
  }
  startEditorQueue(drafts, { source: 'PDF', notes, onFinish: scan ? reviewed => savePdfScan(scan, reviewed) : null });
}

// Pliki JSON z przepisami (format app/data, także lista przepisów) trafiają do edytora jak przepisy z PDF.
async function startJsonImport(files) {
  const drafts = [];
  const notes = [];
  for (const file of files) {
    try {
      const { recipes, invalid } = parseRecipeJson(await file.text());
      if (!recipes.length) notes.push(`${file.name}: brak przepisu (potrzebne pole „name”).`);
      else if (invalid) notes.push(`${file.name}: pominięto wpisy bez nazwy: ${invalid}.`);
      recipes.forEach(recipe => {
        if (drafts.some(existing => sameRecipeName(existing, recipe))) return;
        drafts.push(recipeToDraft(recipe, { fileName: file.name, json: true, sourceText: JSON.stringify(recipe, null, 2) }));
      });
    } catch {
      notes.push(`${file.name}: nie udało się odczytać pliku.`);
    }
  }
  if (!drafts.length) {
    setPdfImportStatus(notes.join(' ') || 'Nie znaleziono przepisów w plikach JSON.');
    return;
  }
  startEditorQueue(drafts, { source: 'JSON', notes });
}

// ---------- Folder app/data/pdf ----------

// reviewedCount - ile szkiców (od początku) przejrzano; plik trafia na listę, gdy przejrzano wszystkie jego przepisy.
function savePdfScan(scan, reviewedCount) {
  const read = [];
  const unfinished = [];
  (scan.results || []).forEach(result => {
    const done = !result.failed && result.firstIndex + result.count <= reviewedCount;
    const item = { name: result.file.name, size: result.file.size, lastModified: result.file.lastModified, recipes: result.count };
    (done ? read : unfinished).push(item);
  });
  const state = recordPdfScan(scan.state, scan.time, read, unfinished);
  localStorage.setItem(PDF_SCAN_STORAGE_KEY, JSON.stringify(state));
  if (!read.length && !unfinished.length) return '';
  return `Folder ${PDF_DIR}: odczytane pliki ${read.length}${unfinished.length ? `, do ponownego odczytu przy następnym skanowaniu ${unfinished.length}` : ''}.`;
}

function pdfScanMessage(text) {
  setPdfImportStatus(text);
  showPlannerMessage(text);
}

// Zwykłe okno wyboru folderu.
function pickPdfFolderFiles() {
  const input = document.getElementById('pdf-scan-input');
  return new Promise(resolve => {
    const done = files => {
      input.removeEventListener('change', onChange);
      input.removeEventListener('cancel', onCancel);
      input.value = '';
      resolve(files);
    };
    const onChange = () => done([...input.files]);
    const onCancel = () => done(null);
    input.addEventListener('change', onChange);
    input.addEventListener('cancel', onCancel);
    input.click();
  });
}

function offerPdfFolderScan() {
  const dialog = document.getElementById('pdf-scan-dialog');
  if (pdfImportBusy || dialog.open || isEditorImporting()) return;
  const state = parsePdfScanState(localStorage.getItem(PDF_SCAN_STORAGE_KEY));
  const lastScan = state.lastScan ? formatRecipeDate(state.lastScan) : 'jeszcze nie skanowano';
  document.getElementById('pdf-scan-text').innerHTML = [
    `Przeskanować folder app/${RECIPES_DIR}/${PDF_DIR} w poszukiwaniu nowych plików PDF?`,
    `Ostatnie skanowanie: <strong>${escapeHtml(lastScan)}</strong>`,
    `Odczytane wcześniej pliki: <strong>${state.files.length}</strong>`,
    `Po kliknięciu „Skanuj” wskaż folder <strong>app/${RECIPES_DIR}/${PDF_DIR}</strong>.`
  ].join('<br>');
  pdfScanPending = { state };
  document.getElementById('pdf-scan-all').checked = false;
  dialog.showModal();
}

// Wywoływane bezpośrednio z kliknięcia „Skanuj” - okno wyboru folderu musi się otworzyć w tym samym kliknięciu.
function confirmPdfFolderScan() {
  const pending = pdfScanPending;
  pdfScanPending = null;
  document.getElementById('pdf-scan-dialog').close();
  if (!pending) return;
  if (document.getElementById('pdf-scan-all').checked) pending.state = parsePdfScanState('');
  runPdfFolderScan(pending, pickPdfFolderFiles()).catch(() => pdfScanMessage('Nie udało się przeskanować folderu PDF.'));
}

async function runPdfFolderScan({ state }, picked) {
  const time = new Date().toISOString();
  const files = await picked;
  if (!files) {
    setPdfImportStatus('Anulowano skanowanie folderu PDF.');
    return;
  }
  // Tylko pliki leżące bezpośrednio w wybranym folderze (bez podfolderów).
  const found = files.filter(file => /\.pdf$/i.test(file.name) && (file.webkitRelativePath || file.name).split('/').length <= 2);
  const fresh = findNewPdfFiles(found.map(file => ({ name: file.name, size: file.size, lastModified: file.lastModified, file })), state);
  const scan = { state, time };
  if (!fresh.length) {
    const summary = savePdfScan(scan, 0);
    pdfScanMessage(found.length
      ? `Brak nowych plików PDF (plików w folderze: ${found.length}). ${summary}`.trim()
      : `W wybranym folderze nie ma plików PDF - wrzuć je do app/${RECIPES_DIR}/${PDF_DIR}/.`);
    return;
  }
  const changed = fresh.filter(item => item.reason === 'changed').length;
  pdfScanMessage(`Nowe pliki PDF: ${fresh.length - changed}${changed ? `, zmienione: ${changed}` : ''}. Odczytywanie…`);
  await startPdfImport(fresh.map(item => item.file), scan);
}

function setupPdfImport() {
  const pdfInput = document.getElementById('pdf-import-input');
  const jsonInput = document.getElementById('json-import-input');
  // W trakcie przeglądania importu nowy import nie startuje - jego przepisy czekają w edytorze.
  const importIdle = () => {
    if (!isEditorImporting()) return true;
    showPlannerMessage('Najpierw dokończ albo zakończ bieżący import - jego przepisy czekają w zakładce „Nowy / edycja”.');
    selectRecipeHubTab('editor');
    return false;
  };

  document.getElementById('pdf-import-btn').addEventListener('click', () => { if (importIdle()) pdfInput.click(); });
  document.getElementById('json-import-btn').addEventListener('click', () => { if (importIdle()) jsonInput.click(); });
  document.getElementById('pdf-scan-btn').addEventListener('click', () => {
    if (importIdle()) offerPdfFolderScan();
  });
  document.getElementById('pdf-scan-form').addEventListener('submit', event => {
    event.preventDefault();
    confirmPdfFolderScan();
  });
  document.getElementById('pdf-scan-cancel-btn').addEventListener('click', () => {
    pdfScanPending = null;
    document.getElementById('pdf-scan-dialog').close();
  });
  pdfInput.addEventListener('change', async () => {
    const files = [...pdfInput.files];
    pdfInput.value = '';
    if (files.length) await startPdfImport(files);
  });
  jsonInput.addEventListener('change', async () => {
    const files = [...jsonInput.files];
    jsonInput.value = '';
    if (files.length) await startJsonImport(files);
  });
}

document.addEventListener('DOMContentLoaded', setupPdfImport);
