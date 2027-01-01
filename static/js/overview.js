// Strona główna na szerokim ekranie: aktualne dane z każdego modułu zamiast stałej listy funkcji. Na telefonie jej nie ma.
// Tylko pokazuje. Nowsze dane z GitHuba (np. posiłek odhaczony na iPhonie) są tylko w pamięci strony:
// zapisują je i scalają dopiero same moduły (sync.js).

const OVERVIEW_WIDE = window.matchMedia('(min-width: 1001px)');
const OVERVIEW_EVERY = 30000; // ms: nie pyta GitHuba przy każdym powrocie do okna
const overviewNewer = { plan: null, measurements: null };

const overviewRow = (label, value, tone = '') => `<li><span>${label}</span><strong${tone && ` class="${tone}"`}>${value}</strong></li>`;
const overviewDay = date => parseDay(date).toLocaleDateString('pl-PL', { day: '2-digit', month: '2-digit' });

// Bieżący tydzień: z tego urządzenia albo z GitHuba, gdy tam jest późniejszy zapis.
function overviewWeek(now) {
  const monday = mondayKey(dayKey(now));
  const local = plannerWeeks().get(monday);
  const { id } = getCurrentWeekMetadata(parseDay(monday));
  const newer = overviewNewer.plan?.weeks[id];
  if (!newer || (local?.savedAt || '') >= newer.savedAt) return local;
  return weekToDraft(id, newer, recipesToMap(reminderData('planner_premium_recipes_v1')));
}

function overviewMeals(now = new Date()) {
  const week = overviewWeek(now);
  const today = dayKey(now);
  const day = DAYS[(now.getDay() + 6) % 7];
  const meals = week?.meals?.[day] || {};
  const extras = week?.extras?.[day];
  const rows = MEAL_TYPES.filter(meal => meals[meal] || isMealReplaced(extras, meal)).map(meal => {
    const names = isMealReplaced(extras, meal) ? mealExtras(extras, meal).map(({ name }) => name) : [meals[meal].name];
    const mark = isMealEaten(meal, week.eaten?.[day], extras) ? '✓' : week.skipped?.[day]?.[meal] ? '✕' : '○';
    return { mark, html: overviewRow(`${mark} ${recipeTypeLabel(meal)}`, escapeHtml(names.join(', ')), mark === '○' ? '' : 'is-done') };
  });
  const added = Object.values(extras || {}).filter(({ meal }) => !meal);
  if (!rows.length && !added.length) return '';
  const { eaten, planned, totals } = healthFood(new Map([[mondayKey(today), week]]), today);
  return rows.map(({ html }) => html).join('')
    + (added.length ? overviewRow('Dodatki', escapeHtml(added.map(({ name }) => name).join(', '))) : '')
    + overviewRow('Kalorie', planned === null ? `${eaten} kcal` : `${eaten} z ${planned} kcal`)
    + (hasMacros(totals.planned) ? overviewRow('Makro', MACRO_FIELDS.map(field => formatEatenMacro(field, totals.eaten, totals.planned)).join(' · ')) : '');
}

function overviewTrainings(now = new Date()) {
  const today = dayKey(now);
  const list = healthTrainings().filter(item => item.workout && item.date <= today).sort((a, b) => a.date.localeCompare(b.date));
  if (!list.length) return '';
  const recent = list.filter(item => item.date > daysAgo(now, 7));
  const last = list[list.length - 1];
  const age = daysApart(last.date, today);
  return overviewRow('Treningi z 7 dni', recent.length)
    + overviewRow('Czas', formatMinutes(recent.reduce((sum, item) => sum + item.minutes, 0)))
    + overviewRow('Ostatni', ['dziś', 'wczoraj'][age] || `${overviewDay(last.date)} (${age} dni temu)`);
}

const overviewProfile = () => overviewNewer.measurements?.profile || reminderData('measurements_profile_v1') || {};

function overviewWeights() {
  const { startDate = '', goal } = overviewProfile();
  const list = (overviewNewer.measurements?.weight || healthList('measurements_weight_v1'))
    .filter(item => isReminderDate(item?.date) && item.value > 0 && item.date >= startDate)
    .sort((a, b) => a.date.localeCompare(b.date));
  if (!list.length) return '';
  const last = list[list.length - 1];
  const change = (label, from) => {
    const kg = Math.round((last.value - from.value) * 10) / 10;
    const tone = !kg || !['loss', 'gain'].includes(goal) ? '' : (kg < 0) === (goal === 'loss') ? 'is-good' : 'is-watch';
    return overviewRow(label, kg ? `${kg > 0 ? '+' : '−'}${oneDecimal(Math.abs(kg))} kg` : 'bez zmian', tone);
  };
  const next = new Date(parseDay(last.date).getTime());
  next.setDate(next.getDate() + MEASURE_EVERY_DAYS);
  return overviewRow('Waga', `${oneDecimal(last.value)} kg`)
    + (list.length > 1 ? change('Od poprzedniego', list[list.length - 2]) + change('Od początku', list[0]) : '')
    + overviewRow('Ostatni pomiar', overviewDay(last.date))
    + overviewRow('Następny', overviewDay(dayKey(next)));
}

function overviewReport() {
  const { sentDate } = overviewProfile();
  if (!isReminderDate(sentDate)) return '';
  const next = parseDay(sentDate);
  next.setDate(next.getDate() + SEND_EVERY_DAYS);
  return overviewRow('Ostatni raport', overviewDay(sentDate)) + overviewRow('Następny', overviewDay(dayKey(next)));
}

// Kafelek bez danych zostaje przy opisie i liście funkcji.
function renderOverview() {
  Object.entries({ meals: overviewMeals, trainings: overviewTrainings, weights: overviewWeights, report: overviewReport }).forEach(([name, rows]) => {
    const list = document.getElementById(`overview-${name}`);
    try { list.innerHTML = OVERVIEW_WIDE.matches ? rows() : ''; } catch { list.innerHTML = ''; } // zepsuty zapis nie psuje strony
    list.closest('.app-card').classList.toggle('has-overview', Boolean(list.innerHTML));
  });
}

let overviewChecked = 0;
async function refreshOverview() {
  renderOverview();
  const config = readSyncConfig();
  if (!config || !OVERVIEW_WIDE.matches || document.hidden || Date.now() - overviewChecked < OVERVIEW_EVERY) return;
  overviewChecked = Date.now();
  try {
    const response = await githubRequest(config, '/contents/');
    if (!response.ok) return;
    const { files } = readSyncState();
    const shas = Object.fromEntries((await response.json()).map(({ name, sha }) => [name, sha]));
    const read = async (file, unpack) => {
      if (!shas[file] || shas[file] === files[file]?.sha) return null; // to urządzenie ma już tę wersję
      const blob = await githubRequest(config, `/git/blobs/${encodeURIComponent(shas[file])}`, { accept: 'application/vnd.github.raw+json' });
      const content = blob.ok ? JSON.parse(await blob.text()) : null;
      return content?.format === SYNC_FORMAT && content.version <= SYNC_VERSION && isMap(content.data) ? unpack(content.data) : null;
    };
    overviewNewer.plan = await read(SYNC_PLAN_FILE, cleanSyncPlan);
    overviewNewer.measurements = await read('pomiary.json', ({ weight, profile }) => ({ weight: Array.isArray(weight) ? weight : [], profile: isMap(profile) ? profile : null }));
  } catch { /* bez internetu zostają dane z tego urządzenia */ }
  renderOverview();
}

['pageshow', 'focus', 'storage'].forEach(name => window.addEventListener(name, refreshOverview));
OVERVIEW_WIDE.addEventListener('change', refreshOverview);
