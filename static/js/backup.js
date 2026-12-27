// Jedna kopia danych wszystkich aplikacji (strona główna).

const FULL_BACKUP_FORMAT = 'dieta-kopia-calosci';
const FULL_BACKUP_VERSION = 1;
const LAST_BACKUP_KEY = 'dieta_last_backup_v1'; // poza kopią: dotyczy tej przeglądarki
const BACKUP_REMINDER_DAYS = 7;
// Części kopii według początku nazwy klucza. „planner-…” to pomiary z dawnego planera.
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
    ['Notatki', 'measurements_notes_v1'],
    ['Dni z płynami', 'hydration_app_v1']
  ].map(([label, key]) => ({ label, count: count(key) }));
}

// Zwraca { data, exportedAt } albo { error }.
function parseFullBackup(text) {
  let backup;
  try {
    backup = JSON.parse(text.replace(/^\uFEFF/, ''));
  } catch {
    return { error: 'Nie udało się odczytać pliku. Nic nie zmieniono.' };
  }
  if (backup?.format !== FULL_BACKUP_FORMAT) {
    return { error: 'To nie jest kopia wszystkiego. Plik z jednej aplikacji wczytasz przyciskiem Import w tej aplikacji. Nic nie zmieniono.' };
  }
  if (!(backup.version <= FULL_BACKUP_VERSION)) return { error: 'Ta kopia pochodzi z nowszej wersji aplikacji. Nic nie zmieniono.' };
  const { data } = backup;
  try {
    if (!Object.keys(data).length || Object.entries(data).some(([key, value]) => !backupPartOf(key) || typeof value !== 'string')) throw new Error();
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
    if ('planner_premium_recipes_v1' in data) {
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
  const element = document.getElementById('backup-status');
  element.textContent = text;
  element.classList.toggle('is-due', due);
}

function downloadAllData(name) {
  const now = new Date();
  const pad = value => String(value).padStart(2, '0');
  const backup = { format: FULL_BACKUP_FORMAT, version: FULL_BACKUP_VERSION, exportedAt: now.toISOString(), data: readAllData(localStorage) };
  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob([`${JSON.stringify(backup, null, 2)}\n`], { type: 'application/json' }));
  link.download = `${name}-${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}.json`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  return link.download;
}

function backupEverything() {
  const data = readAllData(localStorage);
  if (!Object.keys(data).length) {
    showBackupMessage('Nie ma jeszcze czego kopiować.', true);
    return;
  }
  const fileName = downloadAllData('dieta-kopia');
  localStorage.setItem(LAST_BACKUP_KEY, new Date().toISOString());
  renderBackupStatus();
  const contents = describeData(data).filter(item => item.count).map(item => `${item.label}: ${item.count}`).join(' · ');
  showBackupMessage(`Pobrano plik ${fileName}. ${contents}`);
}

async function restoreEverything(file) {
  if (!file) return;
  const { data, exportedAt, error } = parseFullBackup(await file.text());
  if (error) {
    showBackupMessage(error, true);
    return;
  }
  const current = readAllData(localStorage);
  const now = describeData(current);
  const rows = describeData(data).map((item, i) => `${item.label}: ${now[i].count} → ${item.count}`).join('\n');
  const date = new Date(exportedAt).toLocaleString('pl-PL', { dateStyle: 'long', timeStyle: 'short' });
  if (!confirm(`Wczytać kopię z ${date}? Zastąpi obecne dane.\n\nTeraz → w kopii:\n${rows}\n\nNajpierw zamknij inne karty z Dietą. Obecne dane zostaną pobrane do osobnego pliku.`)) return;

  const safetyFile = Object.keys(current).length ? downloadAllData('dieta-przed-wczytaniem') : '';
  try {
    replaceAllData(localStorage, data);
  } catch {
    showBackupMessage('Nie udało się wczytać kopii. Poprzednie dane zostały przywrócone.', true);
    return;
  }
  showBackupMessage(`Wczytano kopię z ${date}.${safetyFile ? ` Poprzednie dane są w pliku ${safetyFile}.` : ''}`);
}

window.addEventListener('DOMContentLoaded', () => {
  const input = document.getElementById('restore-all-input');
  document.getElementById('backup-all-btn').addEventListener('click', backupEverything);
  document.getElementById('restore-all-btn').addEventListener('click', () => input.click());
  input.addEventListener('change', async () => {
    await restoreEverything(input.files[0]);
    input.value = '';
  });
  renderBackupStatus();
});
