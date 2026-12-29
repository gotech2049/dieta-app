// Jedna kopia danych wszystkich aplikacji (strona „Ustawienia”) i przypomnienie na stronie głównej.

const FULL_BACKUP_FORMAT = 'dieta-kopia-calosci';
const FULL_BACKUP_VERSION = 1;
const PLANNER_FILE_FORMAT = 'planner-zywieniowy-backup'; // dawny eksport bazy przepisów i planu
const RECIPES_KEY = 'planner_premium_recipes_v1';
// Klucze przepisów, które nie należą do planu.
const RECIPE_ONLY_KEYS = [RECIPES_KEY, 'planner_premium_deleted_recipes_v1', 'planner_premium_recipes_replaced_v1', 'planner_premium_pdf_scan_v1'];
const LAST_BACKUP_KEY = 'dieta_last_backup_v1'; // poza kopią: dotyczy tej przeglądarki
const BACKUP_REMINDER_DAYS = 7;
// Części kopii według początku nazwy klucza. „planner-…” to pomiary z dawnego planera,
// „hydration_…” to dawna aplikacja Płyny (starsze kopie).
const BACKUP_PARTS = ['planner_premium_', 'measurements_', 'hydration_', 'planner-'];

function backupPartOf(key) {
  return BACKUP_PARTS.find(prefix => key.startsWith(prefix));
}

function readAllData(storage) {
  const keys = Array.from({ length: storage.length }, (_, i) => storage.key(i)).filter(backupPartOf).sort();
  return Object.fromEntries(keys.map(key => [key, storage.getItem(key)]));
}

function describeData(data) {
  const count = key => {
    const value = JSON.parse(data[key] || '[]');
    return Object.keys(value || {}).length;
  };
  return [
    ['Przepisy', 'planner_premium_recipes_v1'],
    ['Tygodnie w historii', 'planner_premium_weekly_archive_v1'],
    ['Pomiary wagi', 'measurements_weight_v1'],
    ['Pomiary obwodów', 'measurements_circumference_v1'],
    ['Treningi', 'measurements_training_v1'],
    ['Tygodnie treningów dla dietetyka', 'measurements_training_weeks_v1'],
    ['Samopoczucie', 'measurements_notes_v1']
  ].map(([label, key]) => ({ label, count: count(key) }));
}

// Dawny plik z planera: sama baza, sam plan albo oba. Zwraca pełne dane planera po wczytaniu:
// czego w pliku nie ma, zostaje bez zmian, a do bazy trafiają przepisy z planu, których w niej brakuje.
function mergePlannerFile(data, current) {
  const parse = (source, key, empty) => JSON.parse(source[key] || empty);
  const merged = Object.fromEntries(Object.entries(current).filter(([key]) => backupPartOf(key).startsWith('planner')));
  const planKeys = Object.keys(data).filter(key => !RECIPE_ONLY_KEYS.includes(key));
  if (planKeys.length) {
    const isNextWeek = key => key.startsWith('planner_premium_next_');
    const keepNextWeek = !planKeys.some(isNextWeek);
    Object.keys(merged).filter(key => key.startsWith('planner_premium_') && !RECIPE_ONLY_KEYS.includes(key)
      && key !== 'planner_premium_custom_substitutes_v1' && !(keepNextWeek && isNextWeek(key))).forEach(key => delete merged[key]);
    planKeys.forEach(key => { merged[key] = data[key]; });
  }
  const recipes = parse(RECIPES_KEY in data ? data : merged, RECIPES_KEY, '[]');
  if (recipes.some(recipe => typeof recipe.name !== 'string' || !recipe.name.trim())) throw new Error();
  const nameOf = recipe => recipe.name.trim().toLowerCase();
  const names = new Set(recipes.map(nameOf));
  ['planner_premium_weekly_draft_v1', 'planner_premium_next_draft_v1'].forEach(key => {
    Object.values(parse(merged, key, '{}').meals || {}).flatMap(day => Object.values(day || {})).forEach(meal => {
      if (!meal?.name || !Array.isArray(meal.ingredients) || names.has(nameOf(meal))) return;
      names.add(nameOf(meal));
      recipes.push(meal);
    });
  });
  merged[RECIPES_KEY] = JSON.stringify(recipes);
  return merged;
}

// Dawny plik „pomiary-backup-….json” z modułu Pomiary. Tylko dodaje brakujące wpisy, obecne zostają.
const OLD_MEASUREMENT_LISTS = { weights: 'measurements_weight_v1', circumferences: 'measurements_circumference_v1', trainings: 'measurements_training_v1', notes: 'measurements_notes_v1', summaries: 'measurements_training_weeks_v1' };
const isMeasurementsFile = backup => Object.keys(OLD_MEASUREMENT_LISTS).some(kind => Array.isArray(backup?.[kind]));

function mergeMeasurementsFile(backup, current) {
  const merged = Object.fromEntries(Object.entries(current).filter(([key]) => backupPartOf(key) === 'measurements_'));
  Object.entries(OLD_MEASUREMENT_LISTS).forEach(([kind, key]) => {
    const list = JSON.parse(merged[key] || '[]');
    const content = ({ id, ...fields }) => JSON.stringify(Object.entries(fields).sort());
    const known = new Set(list.flatMap(item => [item.id, content(item)]));
    const added = (Array.isArray(backup[kind]) ? backup[kind] : [])
      .filter(item => /^[a-z]_\w+$/.test(item?.id) && /^\d{4}-\d{2}-\d{2}$/.test(item.date) && !known.has(item.id) && !known.has(content(item)));
    merged[key] = JSON.stringify([...list, ...added]);
  });
  const profile = 'measurements_profile_v1';
  if (!merged[profile] && backup.profile) merged[profile] = JSON.stringify(backup.profile);
  return merged;
}

// current - obecne dane, potrzebne przy plikach z samą bazą lub samym planem. Zwraca { data, exportedAt } albo { error }.
function parseFullBackup(text, current = {}) {
  let backup;
  try {
    backup = JSON.parse(text.replace(/^\uFEFF/, ''));
  } catch {
    return { error: 'Nie udało się odczytać pliku. Nic nie zmieniono.' };
  }
  if (isMeasurementsFile(backup)) {
    try {
      return { data: mergeMeasurementsFile(backup, current), exportedAt: backup.exportDate };
    } catch {
      return { error: 'Ten plik jest uszkodzony. Nic nie zmieniono.' };
    }
  }
  const isPlannerFile = backup?.format === PLANNER_FILE_FORMAT;
  if (!isPlannerFile && backup?.format !== FULL_BACKUP_FORMAT) {
    return { error: 'To nie jest kopia danych z tej aplikacji. Nic nie zmieniono.' };
  }
  if (!(backup.version <= FULL_BACKUP_VERSION)) return { error: 'Ta kopia pochodzi z nowszej wersji aplikacji. Nic nie zmieniono.' };
  let { data } = backup;
  try {
    if (!Object.keys(data).length || Object.entries(data).some(([key, value]) => !backupPartOf(key) || typeof value !== 'string')) throw new Error();
    if (isPlannerFile) data = mergePlannerFile(data, current);
    describeData(data);
  } catch {
    return { error: 'Ta kopia jest pusta lub uszkodzona. Nic nie zmieniono.' };
  }
  return { data, exportedAt: backup.exportedAt };
}

// Zastępuje tylko te części, które są w kopii. Gdy zapis się nie uda, przywraca stan sprzed zmiany.
function replaceAllData(storage, data) {
  const before = readAllData(storage);
  const removeParts = parts => Object.keys(readAllData(storage)).filter(key => parts.has(backupPartOf(key))).forEach(key => storage.removeItem(key));
  const parts = new Set(Object.keys(data).map(backupPartOf));
  try {
    removeParts(parts);
    Object.entries(data).forEach(([key, value]) => storage.setItem(key, value));
    // Jak przy imporcie bazy: plik recipes-index.js nie ma dokładać przepisów spoza kopii.
    if (RECIPES_KEY in data) {
      storage.removeItem('planner_premium_deleted_recipes_v1');
      storage.setItem('planner_premium_recipes_replaced_v1', new Date().toISOString());
    }
  } catch (error) {
    removeParts(new Set(BACKUP_PARTS));
    Object.entries(before).forEach(([key, value]) => storage.setItem(key, value));
    throw error;
  }
}

function daysSince(isoDate, now = new Date()) {
  const midnight = date => new Date(date.getFullYear(), date.getMonth(), date.getDate());
  return Math.round((midnight(now) - midnight(new Date(isoDate))) / 86400000);
}

function describeLastBackup(isoDate, now = new Date()) {
  const days = isoDate ? daysSince(isoDate, now) : NaN;
  if (Number.isNaN(days)) return { text: 'Nie ma jeszcze kopii.', due: true };
  const when = days <= 0 ? 'dziś' : days === 1 ? 'wczoraj' : `${days} dni temu`;
  const due = days >= BACKUP_REMINDER_DAYS;
  return { text: `Ostatnia kopia: ${when}.${due ? ' Czas na nową.' : ''}`, due };
}

function showBackupMessage(text, isError = false) {
  const element = document.getElementById('backup-message');
  element.textContent = text;
  element.classList.toggle('is-error', isError);
}

function renderBackupStatus() {
  const { text, due } = describeLastBackup(localStorage.getItem(LAST_BACKUP_KEY));
  const status = document.getElementById('backup-status');
  if (status) {
    status.textContent = text;
    status.classList.toggle('is-due', due);
  }
  // Pasek na stronie głównej i na górze Ustawień: tylko gdy jest co kopiować. Na telefonie i iPadzie ukrywa go files.js.
  const reminder = document.getElementById('backup-reminder');
  if (!reminder) return;
  reminder.hidden = !due || !Object.keys(readAllData(localStorage)).length;
  document.getElementById('backup-reminder-text').textContent = due ? `Zrób kopię danych na tym komputerze. ${text.replace(' Czas na nową.', '')}` : '';
  if (status) status.hidden = !reminder.hidden; // pasek mówi to samo
  if (status && !reminder.hidden) status.closest('details').open = true; // przycisk kopii od razu widoczny
}

function downloadAllData(name) {
  const now = new Date();
  const pad = value => String(value).padStart(2, '0');
  const backup = { format: FULL_BACKUP_FORMAT, version: FULL_BACKUP_VERSION, exportedAt: now.toISOString(), data: readAllData(localStorage) };
  const blob = new Blob([`${JSON.stringify(backup, null, 2)}\n`], { type: 'application/json' });
  return saveFile(blob, `${name}-${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}.json`);
}

// Sprawdzane po wejściu na stronę, a nie po kliknięciu: zapis w folderze musi nastąpić zaraz po kliknięciu.
let syncCheck = Promise.resolve([]);

async function backupEverything() {
  const data = readAllData(localStorage);
  if (!Object.keys(data).length) {
    showBackupMessage('Nie ma jeszcze czego kopiować.', true);
    return;
  }
  const newer = await syncCheck;
  // Pomiary Ustawienia synchronizują same, więc po udanej synchronizacji nie trzeba ich otwierać.
  const modules = newer && newer.filter(name => !syncedHere || name !== 'Pomiary i postępy');
  if (modules?.length) {
    const names = modules.map(name => `„${name}”`).join(' i ');
    if (!confirm(`Na innym urządzeniu są nowsze dane, których ten komputer jeszcze nie pobrał.\n\nOtwórz tutaj ${names}, poczekaj na napis „Zsynchronizowano” i wróć zrobić kopię.\n\nZrobić kopię teraz, bez tych zmian?`)) {
      showBackupMessage(`Kopia nie powstała. Najpierw otwórz ${names} i poczekaj na „Zsynchronizowano”.`, true);
      return;
    }
  }
  const saved = await downloadAllData('dieta-kopia');
  localStorage.setItem(LAST_BACKUP_KEY, new Date().toISOString());
  renderBackupStatus();
  const contents = describeData(data).filter(item => item.count).map(item => `${item.label}: ${item.count}`).join(' · ');
  const unsure = modules === null ? ' Nie udało się sprawdzić, czy na GitHubie są nowsze dane z innych urządzeń.' : modules.length ? ' Bez najnowszych zmian z innych urządzeń.' : '';
  showBackupMessage(`${saved.text} ${contents}${unsure}`);
}

async function restoreEverything(file) {
  if (!file) return;
  const current = readAllData(localStorage);
  const { data, exportedAt, error } = parseFullBackup(await file.text(), current);
  if (error) {
    showBackupMessage(error, true);
    return;
  }
  const now = describeData(current);
  // Części, których nie ma w pliku, zostają bez zmian.
  const parts = new Set(Object.keys(data).map(backupPartOf));
  const kept = Object.fromEntries(Object.entries(current).filter(([key]) => !parts.has(backupPartOf(key))));
  const rows = describeData({ ...kept, ...data }).map((item, i) => `${item.label}: ${now[i].count} → ${item.count}`).join('\n');
  const date = Number.isNaN(Date.parse(exportedAt)) ? 'nieznanego dnia' : new Date(exportedAt).toLocaleString('pl-PL', { dateStyle: 'long', timeStyle: 'short' });
  const everywhere = readSyncConfig() && Object.keys(data).some(key => !key.startsWith('hydration_')) ? '\n\nTo urządzenie jest połączone z GitHubem, więc przepisy, plan i pomiary z kopii zmienią się też na pozostałych urządzeniach.' : '';
  if (!confirm(`Wczytać kopię z ${date}? Zastąpi obecne dane.\n\nTeraz → po wczytaniu:\n${rows}${everywhere}\n\nNajpierw zamknij inne karty z Dietą. Obecne dane zostaną zapisane w osobnym pliku.`)) return;

  const safetyFile = Object.keys(current).length ? (await downloadAllData('dieta-przed-wczytaniem')).name : '';
  try {
    replaceAllData(localStorage, data);
  } catch {
    showBackupMessage('Nie udało się wczytać kopii. Poprzednie dane zostały przywrócone.', true);
    return;
  }
  window.dispatchEvent(new Event('storage')); // „Moje dane” i cel na pasku od razu z kopii
  showBackupMessage(`Wczytano kopię z ${date}.${safetyFile ? ` Poprzednie dane są w pliku ${safetyFile}.` : ''}`);
}

window.addEventListener('DOMContentLoaded', () => {
  const input = document.getElementById('restore-all-input');
  if (!input) return; // strona główna
  document.getElementById('backup-all-btn').addEventListener('click', backupEverything);
  document.getElementById('restore-all-btn').addEventListener('click', () => input.click());
  input.addEventListener('change', async () => {
    await restoreEverything(input.files[0]);
    input.value = '';
  });
});

// Działa też po powrocie strzałką „wstecz”.
window.addEventListener('pageshow', () => {
  renderBackupStatus();
  if (document.getElementById('backup-all-btn') && !isPhoneOrTablet(navigator)) syncCheck = modulesToSync();
});
