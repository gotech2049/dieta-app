// Przypomnienia o posiłkach: powiadomienia tylko na iPhone'a, włączane w Ustawieniach.
// Zamknięta aplikacja nie może sama nic wysłać, więc robi to automat w prywatnym repozytorium (tools/przypomnienia).
// Tu powstają klucz i adres telefonu. Trafiają do powiadomienia.json w tym repozytorium, a na telefonie zostają tylko godziny.

const MEAL_PUSH_KEY = 'dieta_meal_push_v1'; // { on, times }
const MEAL_PUSH_FILE = 'powiadomienia.json';
const MEAL_PUSH_TIMES = ['12:00', '15:00', '18:00', '20:30']; // do kiedy mają być załatwione 1, 2, 3 i 4 posiłki
const MEAL_PUSH_FROM = '08:00'; // automat pracuje w tych godzinach
const MEAL_PUSH_TO = '21:30';

function readMealPush() {
  try {
    const saved = JSON.parse(localStorage.getItem(MEAL_PUSH_KEY) || 'null');
    return { on: saved?.on === true, times: areMealTimes(saved?.times) ? saved.times : MEAL_PUSH_TIMES };
  } catch {
    return { on: false, times: MEAL_PUSH_TIMES };
  }
}

const saveMealPush = data => localStorage.setItem(MEAL_PUSH_KEY, JSON.stringify(data));

// Cztery godziny, każda późniejsza od poprzedniej.
function areMealTimes(times) {
  return Array.isArray(times) && times.length === MEAL_PUSH_TIMES.length
    && times.every((time, i) => /^\d{2}:\d{2}$/.test(time) && time >= MEAL_PUSH_FROM && time <= MEAL_PUSH_TO && (!i || time > times[i - 1]));
}

const toBase64Url = bytes => btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

async function createPushKeys() {
  const { publicKey, privateKey } = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
  const { kty, crv, x, y, d } = await crypto.subtle.exportKey('jwk', privateKey);
  const raw = await crypto.subtle.exportKey('raw', publicKey);
  return { raw, publicKey: toBase64Url(raw), privateKey: { kty, crv, x, y, d } };
}

// change dostaje zapisaną treść i zwraca nową. Repozytorium musi być prywatne.
async function changeMealPushFile(change) {
  const config = readSyncConfig();
  if (!config) throw new SyncError('Najpierw połącz to urządzenie w „Synchronizacji”.');
  await verifySyncRepo(config);
  for (let attempt = 0; attempt < 3; attempt++) {
    const response = await githubRequest(config, '/contents/');
    if (!response.ok && response.status !== 404) throw new SyncError(`GitHub odpowiedział błędem ${response.status}.`);
    const sha = response.ok ? (await response.json()).find(item => item.name === MEAL_PUSH_FILE)?.sha : undefined;
    let content = null;
    if (sha) {
      const blob = await githubRequest(config, `/git/blobs/${encodeURIComponent(sha)}`, { accept: 'application/vnd.github.raw+json' });
      if (!blob.ok) throw new SyncError('Nie udało się pobrać ustawień powiadomień.');
      try { content = JSON.parse(await blob.text()); } catch { content = null; }
    }
    if (await uploadSyncFile(config, MEAL_PUSH_FILE, `${JSON.stringify(change(content), null, 1)}\n`, sha)) return;
  }
  throw new SyncError('Inne urządzenie właśnie zapisuje dane. Spróbuj ponownie za chwilę.');
}

async function enableMealPush(times) {
  // Zgoda jako pierwsza: iPhone pyta o nią tylko zaraz po dotknięciu przycisku.
  if (await Notification.requestPermission() !== 'granted') throw new SyncError('Brak zgody na powiadomienia. Włącz je w iPhonie: Ustawienia → Powiadomienia → Dieta.');
  const { pushManager } = await navigator.serviceWorker.ready;
  await (await pushManager.getSubscription())?.unsubscribe(); // stary adres był do starego klucza
  const { raw, publicKey, privateKey } = await createPushKeys();
  const subscription = (await pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: raw })).toJSON();
  await changeMealPushFile(() => ({
    enabled: true, times, site: location.origin, publicKey, privateKey,
    subscription: { endpoint: subscription.endpoint, keys: subscription.keys }, test: new Date().toISOString()
  }));
  saveMealPush({ on: true, times });
}

async function disableMealPush(times) {
  await changeMealPushFile(() => ({ enabled: false })); // klucz i adres telefonu znikają z pliku
  saveMealPush({ on: false, times });
  const { pushManager } = await navigator.serviceWorker.ready;
  await (await pushManager.getSubscription())?.unsubscribe();
}

// Gdy pliku już nie ma, trzeba włączyć od nowa.
async function updateMealTimes(times) {
  await changeMealPushFile(content => {
    if (!content?.enabled) throw new SyncError('Powiadomienia są wyłączone. Włącz je ponownie.');
    return { ...content, times };
  });
  saveMealPush({ on: true, times });
}

function setupMealPush() {
  const section = document.getElementById('meal-push');
  if (!/iPhone/.test(navigator.userAgent)) return;
  section.hidden = false;
  const form = document.getElementById('meal-push-form');
  const inputs = [...form.querySelectorAll('input[type="time"]')];
  const button = form.querySelector('button');
  const message = document.getElementById('meal-push-message');
  const say = (text, isError = false) => {
    message.textContent = text;
    message.classList.toggle('is-error', isError);
  };
  const missing = !readSyncConfig() ? 'Najpierw połącz iPhone’a w „Synchronizacji”.'
    : navigator.standalone === false ? 'Otwórz Dietę ikoną z ekranu początkowego.'
    : !('PushManager' in window && 'Notification' in window) ? 'Potrzebny jest iOS 16.4 lub nowszy.' : '';
  const render = () => {
    const { on, times } = readMealPush();
    inputs.forEach((input, i) => { input.value = times[i]; });
    document.getElementById('meal-push-state').textContent = missing || (on ? '✓ Włączone na tym iPhonie.' : 'Wyłączone.');
    form.hidden = Boolean(missing);
    button.textContent = on ? 'Wyłącz' : 'Włącz powiadomienia';
    button.className = on ? 'secondary' : 'primary';
  };
  const typedTimes = () => {
    const times = inputs.map(input => input.value);
    if (!areMealTimes(times)) throw new SyncError(`Godziny muszą iść po kolei, od ${MEAL_PUSH_FROM} do ${MEAL_PUSH_TO}.`);
    return times;
  };
  const attempt = async action => {
    try {
      await action();
    } catch (error) {
      say(error instanceof SyncError ? error.message : 'Nie udało się. Spróbuj ponownie za chwilę.', true);
    }
  };
  // Jedno po drugim: dotknięcie „Wyłącz” tuż po zmianie godziny czeka na jej zapis.
  let queue = Promise.resolve();
  const enqueue = action => { queue = queue.then(() => attempt(action)); return queue; };
  form.addEventListener('submit', async event => {
    event.preventDefault();
    const turnOff = readMealPush().on;
    button.disabled = true;
    const work = async () => {
      const times = turnOff ? readMealPush().times : typedTimes();
      say('Chwileczkę…');
      await (turnOff ? disableMealPush(times) : enableMealPush(times));
      render();
      say(turnOff ? '' : 'Za chwilę przyjdzie próbne powiadomienie.');
    };
    // Włączanie bez kolejki: iPhone pyta o zgodę tylko zaraz po dotknięciu.
    await (turnOff ? enqueue(work) : attempt(work));
    button.disabled = false;
  });
  // Godziny zapisują się same po wyjściu z pól. Zdarzenie „change” na iPhonie odzywa się już przy kręceniu kółkiem.
  form.addEventListener('focusout', event => {
    if (inputs.includes(event.relatedTarget) || !readMealPush().on) return;
    enqueue(async () => {
      const { on, times: saved } = readMealPush();
      if (!on || inputs.map(input => input.value).join() === saved.join()) return;
      const times = typedTimes();
      say('Chwileczkę…');
      await updateMealTimes(times);
      say('✓ Zapisano godziny.');
    });
  });
  render();
  // iPhone potrafi sam skasować adres do powiadomień, np. po ponownym dodaniu ikony.
  if (!missing && readMealPush().on) {
    navigator.serviceWorker?.ready.then(({ pushManager }) => pushManager.getSubscription()).then(subscription => {
      if (subscription) return;
      saveMealPush({ ...readMealPush(), on: false });
      render();
      say('Powiadomienia przestały działać na tym iPhonie. Włącz je ponownie.', true);
    }).catch(() => {});
  }
}

window.addEventListener('DOMContentLoaded', setupMealPush);
