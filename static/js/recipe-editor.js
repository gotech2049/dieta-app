// Wspólny formularz przepisu w centrum przepisów, w trzech trybach:
// new - nowy przepis, edit - edycja przepisu z bazy, import - kolejka przepisów z PDF lub JSON.
// Weryfikacja, przeliczenia i format bazy: recipe-import.js; zapis: app.js (storeRecipe).

const ISSUE_ICONS = { error: '✗', warning: '⚠', info: 'ℹ' };

function blankIngredient() {
  return { name: '', amount: '', original: '', status: 'edited', note: '' };
}

function emptyRecipeDraft() {
  return { name: '', type: 'śniadanie', calories: 0, description: '', ingredients: [blankIngredient()], replacements: [], portions: 1, meta: {} };
}

function newEditorState(overrides = {}) {
  return { mode: 'new', drafts: [emptyRecipeDraft()], index: 0, added: 0, skipped: 0, saved: [], original: null, snapshot: '', source: '', onFinish: null, ...overrides };
}

let recipeEditor = newEditorState();

function currentDraft() {
  return recipeEditor.drafts[recipeEditor.index];
}

function isEditorImporting() {
  return recipeEditor.mode === 'import';
}

function resetRecipeEditor() {
  recipeEditor = newEditorState();
  showEditorDraft();
}

// Nowy przepis albo edycja istniejącego. Nie przerywa trwającego importu.
function openRecipeEditor({ recipe = null } = {}) {
  if (isEditorImporting()) {
    showPlannerMessage('Najpierw dokończ albo zakończ import - jego przepisy czekają w edytorze.');
    showEditorDraft();
    selectRecipeHubTab('editor');
    return false;
  }
  if (editorHasUnsavedWork() && !confirm('W formularzu jest niezapisany przepis. Porzucić go?')) {
    selectRecipeHubTab('editor');
    return false;
  }
  recipeEditor = newEditorState(recipe
    ? { mode: 'edit', drafts: [recipeToDraft(recipe)], original: recipe }
    : {});
  showEditorDraft();
  recipeEditor.snapshot = JSON.stringify(syncEditorDraftFromForm());
  selectRecipeHubTab('editor');
  document.getElementById('pdf-name').focus();
  return true;
}

// Niezapisana praca w formularzu: zmieniony przepis z bazy albo wypełniony nowy.
function editorHasUnsavedWork() {
  if (recipeEditor.mode === 'edit') return JSON.stringify(syncEditorDraftFromForm()) !== recipeEditor.snapshot;
  if (recipeEditor.mode !== 'new') return false;
  const draft = syncEditorDraftFromForm();
  return Boolean(cleanImportLine(draft.name) || cleanImportLine(draft.description)
    || draft.ingredients.some(item => cleanImportLine(item.name) || cleanImportLine(item.amount)));
}

// Kolejka szkiców z importu (PDF lub JSON). onFinish(reviewedCount) może zwrócić dopisek do komunikatu.
// Nie zastępuje trwającego importu ani - bez pytania - niezapisanego przepisu w edytorze.
function startEditorQueue(drafts, { source = 'PDF', notes = [], onFinish = null } = {}) {
  if (isEditorImporting()) {
    setPdfImportStatus('Najpierw dokończ albo zakończ bieżący import.');
    return false;
  }
  if (editorHasUnsavedWork() && !confirm('W edytorze jest niezapisany przepis. Zastąpić go przepisami z importu?')) {
    setPdfImportStatus('Import anulowany - w edytorze czeka niezapisany przepis.');
    return false;
  }
  recipeEditor = newEditorState({ mode: 'import', drafts, source, onFinish });
  setPdfImportStatus(`Znaleziono przepisów: ${drafts.length}. Sprawdź i popraw każdy w edytorze przed dodaniem.${notes.length ? ` ${notes.join(' ')}` : ''}`);
  openRecipesHub('editor');
  showEditorDraft();
  return true;
}

function formatReplacementsText(replacements) {
  return (replacements || []).map(item => `${item.ingredient} - ${(item.options || []).join(', ')}`).join('\n');
}

function renderEditorIngredients(ingredients) {
  const list = document.getElementById('pdf-ingredients');
  list.innerHTML = ingredients.map((item, index) => {
    const showOriginal = item.original && cleanImportLine(item.original) !== `${item.name} - ${item.amount}`;
    return `
      <li class="pdf-ingredient" data-index="${index}">
        <input class="pdf-ingredient-name" value="${escapeHtml(item.name)}" placeholder="nazwa" list="ingredient-suggestions" aria-label="Nazwa składnika ${index + 1}" autocomplete="off" />
        <input class="pdf-ingredient-amount" value="${escapeHtml(item.amount)}" placeholder="np. 250 g" aria-label="Ilość składnika ${index + 1}" autocomplete="off" />
        <span class="pdf-ingredient-state" aria-hidden="true"></span>
        <button type="button" class="pdf-ingredient-remove" data-index="${index}" aria-label="Usuń składnik ${index + 1}" title="Usuń składnik">✕</button>
        ${showOriginal ? `<small class="pdf-ingredient-original">Źródło: ${escapeHtml(item.original)}</small>` : ''}
      </li>`;
  }).join('') || '<li class="pdf-ingredient-empty">Brak składników - dodaj je przyciskiem poniżej albo wklej listę.</li>';
}

const EDITOR_LABELS = {
  new: { title: () => 'Nowy przepis', cancel: 'Wyczyść', cancelTitle: 'Wyczyść formularz', save: 'Zapisz przepis' },
  edit: { title: state => `Edycja: ${state.original?.name || ''}`, cancel: 'Anuluj edycję', cancelTitle: 'Wróć do bazy bez zapisywania', save: 'Zapisz zmiany' },
  import: { title: state => `Przepis z importu (${state.source})`, cancel: 'Zakończ import', cancelTitle: 'Przerwij przeglądanie pozostałych przepisów', save: 'Dodaj do bazy' }
};

function applyEditorMode() {
  const { mode, index, drafts } = recipeEditor;
  const labels = EDITOR_LABELS[mode];
  const meta = currentDraft()?.meta || {};
  document.getElementById('pdf-import-title').textContent = labels.title(recipeEditor);
  const counter = document.getElementById('pdf-import-counter');
  counter.hidden = mode !== 'import';
  counter.textContent = `${index + 1} z ${drafts.length}`;
  const pages = meta.pages?.length ? `strona ${meta.pages[0]}${meta.pages.length > 1 ? `-${meta.pages[meta.pages.length - 1]}` : ''}` : '';
  const source = document.getElementById('pdf-import-source');
  source.hidden = mode !== 'import';
  source.textContent = [meta.fileName, pages, meta.json ? 'plik JSON' : meta.ocr ? 'odczyt OCR' : 'tekst z PDF'].filter(Boolean).join(' • ');
  const sourceText = document.querySelector('#pdf-import-form .pdf-source-text');
  sourceText.hidden = !meta.sourceText;
  sourceText.open = false;
  document.getElementById('pdf-source-text').textContent = meta.sourceText || '';
  const cancel = document.getElementById('pdf-import-cancel-btn');
  cancel.textContent = labels.cancel;
  cancel.title = labels.cancelTitle;
  document.getElementById('pdf-skip-btn').hidden = mode !== 'import';
  document.getElementById('pdf-save-btn').textContent = labels.save;
}

function showEditorDraft() {
  const draft = currentDraft();
  if (!draft) {
    finishEditorQueue();
    return;
  }
  const form = document.getElementById('pdf-import-form');
  form.elements.name.value = draft.name || '';
  form.elements.type.value = draft.type || 'obiad';
  form.elements.calories.value = Number(draft.calories) || 0;
  MACRO_FIELDS.forEach(field => {
    form.elements[field].value = Number(draft[field]) > 0 ? draft[field] : '';
  });
  form.elements.portions.value = Number(draft.portions) || 1;
  form.elements.description.value = draft.description || '';
  form.elements.replacements.value = formatReplacementsText(draft.replacements);
  renderEditorIngredients(draft.ingredients || []);
  applyEditorMode();
  updateEditorVerification();
  document.getElementById('hub-panel-editor').scrollTop = 0;
}

// Przepisuje wartości z formularza do bieżącego szkicu.
function syncEditorDraftFromForm() {
  const draft = currentDraft();
  const form = document.getElementById('pdf-import-form');
  draft.name = form.elements.name.value;
  draft.type = form.elements.type.value;
  draft.calories = form.elements.calories.value.trim() === '' ? 0 : Number(form.elements.calories.value.replace(',', '.'));
  MACRO_FIELDS.forEach(field => {
    const raw = form.elements[field].value.trim().replace(',', '.');
    if (raw) draft[field] = Number(raw);
    else delete draft[field];
  });
  draft.portions = Number(form.elements.portions.value) || 1;
  draft.description = form.elements.description.value;
  draft.replacements = parseReplacements(form.elements.replacements.value)
    .map(item => ({ ingredient: canonicalIngredientName(item.ingredient), options: item.options }));
  return draft;
}

// Szkic do weryfikacji i zapisu - bez całkiem pustych wierszy składników (indeksy wskazują wiersze w formularzu).
function editorDraftForSave() {
  const draft = syncEditorDraftFromForm();
  const kept = (draft.ingredients || [])
    .map((item, index) => ({ item, index }))
    .filter(({ item }) => cleanImportLine(item.name) || cleanImportLine(item.amount));
  return { draft: { ...draft, ingredients: kept.map(entry => entry.item) }, rowIndexes: kept.map(entry => entry.index) };
}

function updateEditorVerification() {
  const { draft, rowIndexes } = editorDraftForSave();
  const original = recipeEditor.original;
  const existing = readRecipes().filter(recipe => !(original && sameRecipeName(recipe, original)));
  const issues = verifyRecipeDraft(draft, existing)
    .map(issue => (issue.index === undefined ? issue : { ...issue, index: rowIndexes[issue.index] }));
  const errors = issues.filter(issue => issue.level === 'error');
  const warnings = issues.filter(issue => issue.level === 'warning');
  const summary = errors.length
    ? { level: 'error', text: `Do poprawy: ${errors.length}${warnings.length ? `, ostrzeżeń: ${warnings.length}` : ''}. Przepis zapiszesz po usunięciu błędów.` }
    : warnings.length
      ? { level: 'warning', text: `Bez błędów, ale sprawdź ostrzeżenia (${warnings.length}).` }
      : { level: 'ok', text: 'Przepis zweryfikowany - nie wykryto problemów.' };

  const list = document.getElementById('pdf-import-issues');
  list.innerHTML = [
    `<li class="pdf-issue pdf-issue--summary pdf-issue--${summary.level}">${summary.level === 'ok' ? '✓' : ISSUE_ICONS[summary.level]} ${escapeHtml(summary.text)}</li>`,
    ...issues.map((issue, position) => `
      <li class="pdf-issue pdf-issue--${issue.level}">
        <button type="button" class="pdf-issue-link" data-issue="${position}">${ISSUE_ICONS[issue.level]} ${escapeHtml(issue.message)}</button>
      </li>`)
  ].join('');
  list.dataset.issues = JSON.stringify(issues.map(({ field, index }) => ({ field, index })));

  document.querySelectorAll('#pdf-ingredients .pdf-ingredient').forEach(row => {
    const index = Number(row.dataset.index);
    const rowIssues = issues.filter(issue => issue.field === 'ingredients' && issue.index === index);
    const empty = !rowIndexes.includes(index);
    const level = rowIssues.some(issue => issue.level === 'error') ? 'error' : rowIssues.some(issue => issue.level === 'warning') ? 'warning' : empty ? 'empty' : 'ok';
    row.dataset.level = level;
    row.querySelector('.pdf-ingredient-state').textContent = level === 'ok' ? '✓' : level === 'empty' ? '' : ISSUE_ICONS[level];
    row.title = rowIssues.map(issue => issue.message).join('\n');
  });
  const form = document.getElementById('pdf-import-form');
  const fieldHasError = field => errors.some(issue => issue.field === field);
  form.elements.name.toggleAttribute('aria-invalid', fieldHasError('name'));
  form.elements.calories.toggleAttribute('aria-invalid', fieldHasError('calories'));
  return { issues, draft };
}

function focusEditorIssue(issue) {
  const form = document.getElementById('pdf-import-form');
  const targets = {
    name: form.elements.name,
    type: form.elements.type,
    calories: form.elements.calories,
    macros: form.elements.protein,
    portions: form.elements.portions,
    description: form.elements.description,
    ocr: document.querySelector('#pdf-import-form .pdf-source-text summary')
  };
  let target = targets[issue.field];
  if (issue.field === 'ingredients') {
    const row = document.querySelector(`#pdf-ingredients .pdf-ingredient[data-index="${issue.index}"]`);
    const amountInvalid = row && !isValidIngredientAmount(row.querySelector('.pdf-ingredient-amount').value);
    target = row
      ? row.querySelector(amountInvalid && row.querySelector('.pdf-ingredient-name').value.trim() ? '.pdf-ingredient-amount' : '.pdf-ingredient-name')
      : document.getElementById('pdf-add-ingredient-btn');
  }
  if (issue.field === 'ocr') document.querySelector('#pdf-import-form .pdf-source-text').open = true;
  target?.focus();
  target?.scrollIntoView?.({ block: 'center', behavior: 'smooth' });
}

function nextEditorDraft() {
  recipeEditor.index++;
  if (recipeEditor.index >= recipeEditor.drafts.length) finishEditorQueue();
  else showEditorDraft();
}

// Koniec importu: podsumowanie, jeden zapis plików app/data dla wszystkich dodanych przepisów, powrót do zakładki „Dodaj z pliku”.
function finishEditorQueue() {
  if (!isEditorImporting()) return;
  const { drafts, index, added, skipped, saved, onFinish, source } = recipeEditor;
  const remaining = Math.max(0, drafts.length - index);
  const parts = [`Import ${source} zakończony: dodano ${added}`];
  if (skipped) parts.push(`pominięto ${skipped}`);
  if (remaining) parts.push(`nie przejrzano ${remaining}`);
  const text = `${parts.join(', ')}.`;
  setPdfImportStatus(text);
  showPlannerMessage(text);
  if (onFinish) Promise.resolve(onFinish(index)).then(summary => { if (summary) setPdfImportStatus(`${text} ${summary}`); }).catch(() => {});
  recipeEditor = newEditorState();
  showEditorDraft();
  selectRecipeHubTab('import');
}

function saveEditorDraft() {
  const { issues, draft } = updateEditorVerification();
  const firstError = issues.find(issue => issue.level === 'error');
  if (firstError) {
    focusEditorIssue(firstError);
    return;
  }
  const recipe = storeRecipe(draftToRecipe(draft), recipeEditor.original);
  if (isEditorImporting()) {
    recipeEditor.added++;
    recipeEditor.saved.push(recipe);
    setPdfImportStatus(`Dodano „${recipe.name}” do bazy przepisów.`);
    nextEditorDraft();
    return;
  }
  showPlannerMessage(recipeEditor.mode === 'edit' ? `Zapisano zmiany w „${recipe.name}”.` : `Przepis „${recipe.name}” został zapisany.`);
  resetRecipeEditor();
  selectRecipeHubTab('base');
}

function downloadEditorDraft() {
  const { issues, draft } = updateEditorVerification();
  // Duplikat nazwy nie przeszkadza w pobraniu pliku - pozostałe błędy dałyby niepoprawny JSON.
  const blocking = issues.find(issue => issue.level === 'error' && !(issue.field === 'name' && cleanImportLine(draft.name)));
  if (blocking) {
    focusEditorIssue(blocking);
    return;
  }
  const recipe = draftToRecipe(draft);
  const blob = new Blob([`${JSON.stringify(cleanRecipe(recipe), null, 2)}\n`], { type: 'application/json' });
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = recipeFileName(recipe);
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  showPlannerMessage(`Pobrano ${link.download} - plik wczytasz w zakładce „Dodaj z pliku”.`);
}

function cancelEditor() {
  if (isEditorImporting()) {
    finishEditorQueue();
    return;
  }
  const wasEditing = recipeEditor.mode === 'edit';
  resetRecipeEditor();
  if (wasEditing) selectRecipeHubTab('base');
}

// Wklejenie kilku linii do nazwy składnika rozbija je na osobne składniki (np. „mąka - 250 g”).
function pasteIngredientList(event) {
  const input = event.target.closest('.pdf-ingredient-name');
  if (!input) return;
  const lines = (event.clipboardData?.getData('text') || '').split(/\r?\n/).map(line => line.trim()).filter(Boolean);
  if (lines.length < 2) return;
  event.preventDefault();
  const draft = syncEditorDraftFromForm();
  const index = Number(input.closest('.pdf-ingredient').dataset.index);
  const current = draft.ingredients[index];
  const replaceCurrent = current && !cleanImportLine(current.name) && !cleanImportLine(current.amount);
  draft.ingredients.splice(replaceCurrent ? index : index + 1, replaceCurrent ? 1 : 0, ...lines.map(parseIngredientText));
  renderEditorIngredients(draft.ingredients);
  updateEditorVerification();
}

function addEditorIngredientRow() {
  const draft = syncEditorDraftFromForm();
  draft.ingredients.push(blankIngredient());
  renderEditorIngredients(draft.ingredients);
  updateEditorVerification();
  document.querySelector('#pdf-ingredients .pdf-ingredient:last-child .pdf-ingredient-name')?.focus();
}

function setupRecipeEditor() {
  const form = document.getElementById('pdf-import-form');
  const ingredients = document.getElementById('pdf-ingredients');

  form.addEventListener('input', event => {
    const row = event.target.closest('.pdf-ingredient');
    if (row) {
      const item = currentDraft().ingredients[Number(row.dataset.index)];
      item.name = row.querySelector('.pdf-ingredient-name').value;
      item.amount = row.querySelector('.pdf-ingredient-amount').value;
      // Ręcznie poprawiona ilość nie jest już przybliżeniem z pliku.
      item.status = 'edited';
      item.note = '';
    }
    updateEditorVerification();
  });
  form.addEventListener('change', updateEditorVerification);

  // Po wyjściu z pola ilości ujednolicamy zapis, np. „0,25kg” -> „250 g”.
  form.addEventListener('focusout', event => {
    if (!event.target.classList.contains('pdf-ingredient-amount')) return;
    const parsed = parseShoppingAmount(event.target.value);
    if (!parsed.unit || !(parsed.quantity > 0)) return;
    event.target.value = formatShoppingQuantity(parsed.quantity, parsed.unit);
    currentDraft().ingredients[Number(event.target.closest('.pdf-ingredient').dataset.index)].amount = event.target.value;
    updateEditorVerification();
  });

  // Enter w nazwie przechodzi do ilości, w ilości dodaje kolejny składnik - zamiast zapisywać przepis.
  ingredients.addEventListener('keydown', event => {
    if (event.key !== 'Enter') return;
    const row = event.target.closest('.pdf-ingredient');
    if (!row) return;
    event.preventDefault();
    if (event.target.classList.contains('pdf-ingredient-name')) {
      row.querySelector('.pdf-ingredient-amount').focus();
    } else if (row.nextElementSibling) {
      row.nextElementSibling.querySelector('.pdf-ingredient-name')?.focus();
    } else {
      addEditorIngredientRow();
    }
  });
  ingredients.addEventListener('paste', pasteIngredientList);

  ingredients.addEventListener('click', event => {
    const button = event.target.closest('.pdf-ingredient-remove');
    if (!button) return;
    syncEditorDraftFromForm();
    currentDraft().ingredients.splice(Number(button.dataset.index), 1);
    renderEditorIngredients(currentDraft().ingredients);
    updateEditorVerification();
  });

  document.getElementById('pdf-add-ingredient-btn').addEventListener('click', addEditorIngredientRow);

  document.getElementById('pdf-scale-btn').addEventListener('click', () => {
    const draft = syncEditorDraftFromForm();
    if (!(draft.portions > 1)) {
      showPlannerMessage('Podaj liczbę porcji większą od 1, aby przeliczyć przepis na jedną porcję.');
      form.elements.portions.focus();
      return;
    }
    recipeEditor.drafts[recipeEditor.index] = scaleRecipeDraft(draft, draft.portions);
    showEditorDraft();
  });

  document.getElementById('pdf-import-issues').addEventListener('click', event => {
    const button = event.target.closest('.pdf-issue-link');
    if (!button) return;
    const issues = JSON.parse(event.currentTarget.dataset.issues || '[]');
    const issue = issues[Number(button.dataset.issue)];
    if (issue) focusEditorIssue(issue);
  });

  form.addEventListener('submit', event => {
    event.preventDefault();
    saveEditorDraft();
  });
  document.getElementById('pdf-skip-btn').addEventListener('click', () => {
    recipeEditor.skipped++;
    nextEditorDraft();
  });
  document.getElementById('pdf-download-btn').addEventListener('click', downloadEditorDraft);
  document.getElementById('pdf-import-cancel-btn').addEventListener('click', cancelEditor);

  showEditorDraft();
}

document.addEventListener('DOMContentLoaded', setupRecipeEditor);
