// Zapis plików (kopie, Excel, przepisy): w wybranym folderze albo, gdy przeglądarka tego nie umie, w Pobranych.
// Folder wybiera się raz w Ustawieniach. Przeglądarka daje dostęp tylko do niego i może prosić o potwierdzenie.

// Pliki zapisuje się tylko na komputerze. iPad przedstawia się jako Mac, ale ma ekran dotykowy.
const isPhoneOrTablet = ({ userAgent, maxTouchPoints }) => /iPhone|iPad|iPod|Android/.test(userAgent) || (/Macintosh/.test(userAgent) && maxTouchPoints > 1);

function hideFileActions() {
  document.querySelectorAll('[data-saves-file]').forEach(element => element.style.setProperty('display', 'none', 'important'));
}

const canChooseFolder = 'showDirectoryPicker' in window;
let saveFolder = null;

function folderStore(mode, action) {
  return new Promise((resolve, reject) => {
    const opening = indexedDB.open('dieta-pliki', 1);
    opening.onupgradeneeded = () => opening.result.createObjectStore('folder');
    opening.onerror = () => reject(opening.error);
    opening.onsuccess = () => {
      const database = opening.result;
      const transaction = database.transaction('folder', mode);
      const request = action(transaction.objectStore('folder'));
      transaction.oncomplete = () => { database.close(); resolve(request.result); };
      transaction.onabort = () => { database.close(); reject(transaction.error); };
    };
  });
}

async function setSaveFolder(folder) {
  await folderStore('readwrite', store => folder ? store.put(folder, 'zapis') : store.delete('zapis'));
  saveFolder = folder;
}

async function loadSaveFolder() {
  if (!canChooseFolder) return;
  try {
    const stored = await folderStore('readonly', store => store.get('zapis'));
    saveFolder ||= stored || null; // folder wybrany w trakcie odczytu zostaje
  } catch { /* bez zapamiętanego folderu pliki trafiają do Pobranych */ }
}

function downloadFile(blob, name) {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = name;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(link.href), 10000);
}

// Istniejącego pliku nigdy nie zastępuje: drugi tego samego dnia dostaje nazwę „… (2)”.
async function freeFileName(folder, name) {
  const dot = name.lastIndexOf('.');
  for (let number = 1; ; number++) {
    const candidate = number === 1 ? name : `${name.slice(0, dot)} (${number})${name.slice(dot)}`;
    try {
      await folder.getFileHandle(candidate);
    } catch (error) {
      if (error.name === 'NotFoundError') return candidate;
      throw error;
    }
  }
}

// Zwraca { name, text }: nazwę pliku i zdanie, gdzie się znalazł.
async function saveFile(blob, name) {
  if (!saveFolder) {
    downloadFile(blob, name);
    return { name, text: `Pobrano plik ${name}.` };
  }
  try {
    const access = { mode: 'readwrite' };
    if (await saveFolder.queryPermission(access) !== 'granted' && await saveFolder.requestPermission(access) !== 'granted') throw new Error('brak zgody');
    const freeName = await freeFileName(saveFolder, name);
    const writer = await (await saveFolder.getFileHandle(freeName, { create: true })).createWritable();
    await writer.write(blob);
    await writer.close();
    return { name: freeName, text: `Zapisano plik ${freeName} w folderze „${saveFolder.name}”.` };
  } catch {
    downloadFile(blob, name);
    return { name, text: `Brak dostępu do folderu „${saveFolder.name}”, więc plik ${name} jest w Pobranych.` };
  }
}

// ---------- Strona „Ustawienia” ----------

function renderSaveFolder() {
  document.getElementById('folder-info').textContent = !canChooseFolder
    ? 'Ta przeglądarka zapisuje pliki w Pobranych. Folder można wybrać w Edge lub Chrome.'
    : saveFolder
      ? `Kopie, Excel i przepisy zapisują się w folderze „${saveFolder.name}”.`
      : 'Kopie, Excel i przepisy zapisują się w Pobranych. Możesz wybrać folder projektu, np. app\\data\\kopie.';
  document.getElementById('folder-choose').hidden = !canChooseFolder;
  document.getElementById('folder-choose').textContent = saveFolder ? 'Zmień folder' : 'Wybierz folder';
  document.getElementById('folder-forget').hidden = !saveFolder;
}

async function chooseSaveFolder() {
  const message = document.getElementById('folder-message');
  message.textContent = '';
  try {
    await setSaveFolder(await window.showDirectoryPicker({ id: 'dieta', mode: 'readwrite' }));
    message.textContent = 'Zapisano ustawienie.';
  } catch (error) {
    if (error.name !== 'AbortError') message.textContent = 'Nie udało się ustawić folderu. Nic nie zmieniono.';
  }
  renderSaveFolder();
}

const saveFolderReady = loadSaveFolder();
window.addEventListener('DOMContentLoaded', async () => {
  if (isPhoneOrTablet(navigator)) hideFileActions();
  if (!document.getElementById('folder-info')) return;
  document.getElementById('folder-choose').addEventListener('click', chooseSaveFolder);
  document.getElementById('folder-forget').addEventListener('click', async () => {
    await setSaveFolder(null);
    renderSaveFolder();
  });
  renderSaveFolder();
  await saveFolderReady;
  renderSaveFolder();
});
