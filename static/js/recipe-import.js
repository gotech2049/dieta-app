// Odczyt przepisów z tekstu PDF/OCR (bez DOM) - współdzielony przez pdf-import.js i testy w tests/tests.html.
// Korzysta z core.js: parseShoppingAmount, formatShoppingQuantity, scaleIngredientAmount, canonicalIngredientName, sameRecipeName, MACRO_FIELDS.

// Małe litery bez polskich znaków - do porównywania nagłówków i jednostek niezależnie od zapisu w PDF.
function foldPolish(text) {
  return String(text || '')
    .normalize('NFC')
    .toLocaleLowerCase('pl-PL')
    .replace(/ł/g, 'l')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .normalize('NFC');
}

function cleanImportLine(text) {
  return String(text || '').normalize('NFC').replace(/[\u00a0\u2000-\u200b\t]/g, ' ')
    // Pojedyncze znaki-ikony z eksportów PDF (np. „`”) nie są częścią tekstu.
    .replace(/(^|\s)[`´^~]+(?=\s|$)/g, '$1')
    .replace(/\s+/g, ' ').trim();
}

// ---------- Linie tekstu ----------

// Eksporty z programów dietetycznych zapisują tekst w innej kolejności niż na stronie (np. najpierw wszystkie składniki).
// Jeśli tekst „wraca do góry” w tej samej kolumnie, układamy go od góry do dołu; układ wielokolumnowy zostaje bez zmian.
function orderTextItems(items) {
  const words = (items || []).filter(item => String(item.str ?? '').trim());
  const significant = words.filter(item => String(item.str).trim().length > 1);
  const disordered = significant.some((item, index) => {
    if (!index) return false;
    const previous = significant[index - 1];
    const height = Math.abs(Number(previous.height)) || 10;
    return Number(item.y) - Number(previous.y) > height * 2 && Math.abs(Number(item.x) - Number(previous.x)) < 40;
  });
  if (!disordered) return items || [];
  const rows = [];
  words
    .map(item => ({ ...item, eol: false }))
    .sort((a, b) => Number(b.y) - Number(a.y))
    .forEach(item => {
      const row = rows[rows.length - 1];
      const tolerance = Math.max(2, (Math.abs(Number(item.height)) || 10) * 0.5);
      if (row && Math.abs(row.y - Number(item.y)) <= tolerance) row.items.push(item);
      else rows.push({ y: Number(item.y), items: [item] });
    });
  return rows.flatMap(row => row.items.sort((a, b) => Number(a.x) - Number(b.x)));
}

// items: elementy tekstu jednej strony w kolejności z PDF ({ str, x, y, width, height, eol }).
function buildTextLines(items, page = 1) {
  const lines = [];
  let current = null;
  let lastItem = null;
  const flush = () => {
    if (current) {
      // Rozstrzelony tekst („O B I A D”) - PDF zapisuje każdą literę osobno.
      current.text = cleanImportLine(current.text).replace(/(^|\s)((?:\p{L} ){2,}\p{L})(?=\s|$)/gu, (match, space, letters) => space + letters.replace(/ /g, ''));
      if (current.text) lines.push(current);
    }
    current = null;
  };

  orderTextItems(items).forEach(item => {
    const str = String(item.str ?? '');
    const height = Math.abs(Number(item.height)) || 0;
    if (!str.trim()) {
      if (current && str) current.text += ' ';
      if (item.eol) flush();
      lastItem = item.eol ? null : lastItem;
      return;
    }
    const tolerance = Math.max(2, Math.min(height || 10, current?.size || height || 10) * 0.5);
    const sameLine = current && lastItem && Math.abs(Number(item.y) - Number(lastItem.y)) <= tolerance;
    if (!sameLine) {
      flush();
      current = { text: str, size: height, page };
    } else {
      const gap = Number(item.x) - (Number(lastItem.x) + (Number(lastItem.width) || 0));
      const needsSpace = gap > Math.max(height, current.size) * 0.15 && !/\s$/.test(current.text) && !/^\s/.test(str);
      current.text += (needsSpace ? ' ' : '') + str;
      current.size = Math.max(current.size, height);
    }
    lastItem = item;
    if (item.eol) {
      flush();
      lastItem = null;
    }
  });
  flush();
  return lines;
}

const PAGE_NUMBER_PATTERN = /^(?:strona|str\.?)?\s*\d{1,3}(?:\s*(?:\/|z|of)\s*\d{1,3})?$/;

// Usuwa numery stron, linie bez liter i cyfr (ikony) oraz powtarzające się na wielu stronach nagłówki/stopki (np. dane dietetyka).
// Nagłówki sekcji („Sposób przygotowania”) i etykiety posiłków powtarzają się przy każdym przepisie, więc zostają.
function cleanPdfLines(pages) {
  const pageCount = pages.length;
  const counts = new Map();
  pages.forEach(page => {
    new Set(page.map(line => foldPolish(line.text))).forEach(key => counts.set(key, (counts.get(key) || 0) + 1));
  });
  const repeated = key => pageCount >= 3 && counts.get(key) >= Math.max(3, Math.ceil(pageCount / 2));
  return pages.flatMap(page => page.filter(line => {
    const key = foldPolish(line.text);
    if (!key || !/[\p{L}\d]/u.test(key) || PAGE_NUMBER_PATTERN.test(key)) return false;
    return !repeated(key) || Boolean(detectImportHeading(line.text) || mealTypeFromLabel(line.text));
  }));
}

// ---------- Rozpoznawanie fragmentów przepisu ----------

const IMPORT_HEADINGS = [
  { section: 'ingredients', pattern: /^(?:lista |potrzebne |wymagane )?(?:skladniki|skladnikow)/ },
  { section: 'steps', pattern: /^(?:sposob (?:przygotowania|wykonania)|przygotowanie|wykonanie|instrukcj[ae]|kroki|przepis|opis|jak przygotowac|porada|wskazowk[ia]|uwagi)/ },
  { section: 'replacements', pattern: /^(?:mozliwe )?(?:zamienniki|zamiany|zamiana)/ },
  { section: 'nutrition', pattern: /^(?:wartosci odzywcze|wartosc odzywcza|wartosc energetyczna|makroskladniki|makro|kalorycznosc)/ }
];

function detectImportHeading(text) {
  const line = cleanImportLine(text).replace(/^[#*•▪●\s]+/, '');
  const folded = foldPolish(line);
  for (const { section, pattern } of IMPORT_HEADINGS) {
    const match = folded.match(pattern);
    if (!match || /^[a-z0-9]/.test(folded.slice(match[0].length))) continue;
    const after = line.slice(match[0].length);
    const colon = after.indexOf(':');
    if (colon !== -1 && colon < 30) return { section, rest: after.slice(colon + 1).trim() };
    if (/^\s*(?:\([^)]*\))?\s*[.\-–—]?\s*$/.test(after)) return { section, rest: '' };
    // „Składniki na 2 porcje” to nagłówek, ale „Przepis na owsiankę” to już tytuł.
    if (section === 'ingredients' && /^\s*(?:na|dla)\s.{0,25}$/i.test(after)) return { section, rest: '' };
  }
  return null;
}

const MEAL_LABEL_TYPES = {
  sniadanie: 'śniadanie',
  'i sniadanie': 'śniadanie',
  'pierwsze sniadanie': 'śniadanie',
  'ii sniadanie': 'lunch',
  'drugie sniadanie': 'lunch',
  lunch: 'lunch',
  przekaska: 'lunch',
  podwieczorek: 'lunch',
  obiad: 'obiad',
  kolacja: 'kolacja',
  deser: 'deser',
  napoj: 'napój',
  koktajl: 'napój'
};

// Etykieta posiłku w jadłospisie, np. „II ŚNIADANIE (350 kcal)” albo „8:00 Obiad”.
function mealTypeFromLabel(text) {
  const label = foldPolish(cleanImportLine(text))
    .replace(/^(?:posilek\s*\d+\s*[:.\-–—]?\s*)/, '')
    .replace(/^\d{1,2}[:.]\d{2}\s*[-–—]?\s*/, '')
    .replace(/\s*(?:[(\[|:\-–—,].*|\d+\s*kcal.*)$/, '')
    .trim();
  return MEAL_LABEL_TYPES[label] || null;
}

const DAY_HEADING_PATTERN = /^(?:dzien\s*\d+|tydzien\s*\d+|(?:poniedzialek|wtorek|sroda|czwartek|piatek|sobota|niedziela)(?:\s*[(,\-–—].*)?)$/;
const META_LINE_PATTERN = /kcal|\bkj\b|bialk|tluszcz|weglowodan|porcj|czas|\bb\s*[:=]|\bt\s*[:=]|\bw\s*[:=]|^[^:]{1,30}:\s*\S/;

function isTitleCandidate(text) {
  const line = cleanImportLine(text);
  const folded = foldPolish(line);
  if (line.length < 3 || line.length > 80) return false;
  if (!/[a-ząćęłńóśźż]/i.test(line)) return false;
  if (detectImportHeading(line) || mealTypeFromLabel(line) || DAY_HEADING_PATTERN.test(folded)) return false;
  if (META_LINE_PATTERN.test(folded) || PAGE_NUMBER_PATTERN.test(folded)) return false;
  if (/[.:;,]$/.test(line) || /^[•▪●\-–—*+]/.test(line)) return false;
  if (/^\d/.test(line) && parseIngredientText(line).status !== 'invalid') return false;
  return true;
}

const TYPE_KEYWORDS = [
  { type: 'napój', pattern: /koktajl|smoothie|shake|napoj|lemoniad|kakao do picia|do picia/ },
  { type: 'deser', pattern: /deser|ciast|muffin|budyn|lody|brownie|sernik|tiramisu|pudding/ },
  { type: 'śniadanie', pattern: /owsiank|jajecznic|omlet|granol|musli|kanapk|tost|placusz|naleśnik|nalesnik|twarozek|szakszuk/ },
  { type: 'kolacja', pattern: /salat|wrap|tortill|kolacj/ },
  { type: 'obiad', pattern: /zup|krem z|makaron|spaghetti|ryz|risotto|gulasz|kotlet|curry|leczo|pieczon|duszon|filet|kurczak|indyk|losos|dorsz|wolowin|wieprzow|kasz/ }
];

function guessRecipeType(text) {
  const folded = foldPolish(text);
  return TYPE_KEYWORDS.find(item => item.pattern.test(folded))?.type || null;
}

// ---------- Składniki ----------

const IMPORT_UNITS = [
  { pattern: /^(?:g|gr|gram|gramy|gramow|grama)$/, unit: 'g', factor: 1 },
  { pattern: /^(?:dag|dkg|deko|dekagram|dekagramy|dekagramow)$/, unit: 'g', factor: 10 },
  { pattern: /^(?:kg|kilogram|kilogramy|kilogramow|kilograma)$/, unit: 'g', factor: 1000 },
  { pattern: /^(?:ml|mililitr|mililitry|mililitrow|mililitra)$/, unit: 'ml', factor: 1 },
  { pattern: /^(?:l|litr|litry|litrow|litra)$/, unit: 'ml', factor: 1000 },
  { pattern: /^(?:szt|sztuka|sztuki|sztuk)$/, unit: 'szt.', factor: 1 },
  { pattern: /^(?:lyzka|lyzki|lyzek|lyz|lyzk)$/, unit: 'ml', factor: 15, approx: 'łyżka ≈ 15 ml' },
  { pattern: /^(?:lyzeczka|lyzeczki|lyzeczek|lyzecz)$/, unit: 'ml', factor: 5, approx: 'łyżeczka ≈ 5 ml' },
  { pattern: /^(?:szklanka|szklanki|szklanek)$/, unit: 'ml', factor: 250, approx: 'szklanka ≈ 250 ml' },
  { pattern: /^(?:garsc|garsci)$/, unit: 'g', factor: 30, approx: 'garść ≈ 30 g' },
  { pattern: /^(?:szczypta|szczypty|szczypt)$/, unit: 'g', factor: 1, approx: 'szczypta ≈ 1 g' },
  { pattern: /^(?:plaster|plastry|plastrow|plasterek|plasterki|plasterkow)$/, unit: 'szt.', factor: 1, approx: 'plaster = 1 szt.' },
  { pattern: /^(?:zabek|zabki|zabkow)$/, unit: 'szt.', factor: 1, approx: 'ząbek = 1 szt.' },
  { pattern: /^(?:kromka|kromki|kromek)$/, unit: 'szt.', factor: 1, approx: 'kromka = 1 szt.' },
  { pattern: /^(?:opakowanie|opakowania|opakowan|opak)$/, unit: 'szt.', factor: 1, approx: 'opakowanie = 1 szt.' },
  { pattern: /^(?:puszka|puszki|puszek)$/, unit: 'szt.', factor: 1, approx: 'puszka = 1 szt.' }
];

function findImportUnit(word) {
  const key = foldPolish(word).replace(/\.$/, '');
  return key ? IMPORT_UNITS.find(item => item.pattern.test(key)) || null : null;
}

const FRACTIONS = { '½': 0.5, '¼': 0.25, '¾': 0.75, '⅓': 1 / 3, '⅔': 2 / 3 };
const QUANTITY_SOURCE = '(?:\\d+\\s+i\\s+\\d+\\/\\d+|\\d+\\s+\\d+\\/\\d+|\\d+\\/\\d+|\\d*[½¼¾⅓⅔]|\\d+(?:[.,]\\d+)?(?:\\s*[-–]\\s*\\d+(?:[.,]\\d+)?)?)';

function parseImportQuantity(raw) {
  const text = String(raw || '').trim();
  let match = text.match(/^(\d+)\s+(?:i\s+)?(\d+)\/(\d+)$/);
  if (match) return { value: Number(match[1]) + Number(match[2]) / Number(match[3]) };
  match = text.match(/^(\d+)\/(\d+)$/);
  if (match) return { value: Number(match[1]) / Number(match[2]) };
  match = text.match(/^(\d*)([½¼¾⅓⅔])$/);
  if (match) return { value: Number(match[1] || 0) + FRACTIONS[match[2]] };
  match = text.match(/^(\d+(?:[.,]\d+)?)\s*[-–]\s*(\d+(?:[.,]\d+)?)$/);
  if (match) return { value: Number(match[1].replace(',', '.')), range: true };
  const value = Number(text.replace(',', '.'));
  return Number.isFinite(value) ? { value } : null;
}

function cleanIngredientName(name) {
  let cleaned = cleanImportLine(name)
    .replace(/^(?:ok\.?|około|ok)\s+/i, '')
    .replace(/^[,;:\-–—\s]+|[,;:\-–—\s]+$/g, '')
    .replace(/\s*\(\s*\)\s*/g, ' ')
    .trim();
  if (/^\p{Lu}\p{Ll}/u.test(cleaned)) cleaned = cleaned.charAt(0).toLocaleLowerCase('pl-PL') + cleaned.slice(1);
  return canonicalIngredientName(cleaned);
}

// Usuwa z nazwy pozostałe ilości, np. „banan - 1 szt.” -> „banan”, „2 łyżki oliwy” -> „oliwy”.
function stripQuantities(text) {
  return cleanImportLine(text)
    .replace(new RegExp(`\\s*(?:[-–—:]\\s*)?${QUANTITY_SOURCE}\\s*([\\p{L}]+\\.?)?\\s*$`, 'u'), (match, unit) => (!unit || findImportUnit(unit) ? '' : match))
    .replace(new RegExp(`^${QUANTITY_SOURCE}\\s*(?:([\\p{L}]+\\.?)\\s+)?`, 'u'), (match, unit) => (unit && !findImportUnit(unit) ? `${unit} ` : ''))
    .replace(/\s*[-–—:]\s*$/, '');
}

function buildIngredient(original, name, quantity, unitWord, household = '') {
  const parsedQuantity = parseImportQuantity(quantity);
  const unit = unitWord ? findImportUnit(unitWord) : { unit: 'szt.', factor: 1 };
  const cleanName = cleanIngredientName(name);
  if (!parsedQuantity || !unit || parsedQuantity.value <= 0 || !cleanName) return null;
  const amount = formatShoppingQuantity(parsedQuantity.value * unit.factor, unit.unit);
  const notes = [];
  if (unit.approx) notes.push(`${cleanImportLine(quantity)} ${unitWord} → ${amount} (${unit.approx})`);
  if (parsedQuantity.range) notes.push(`zakres „${cleanImportLine(quantity)}” - przyjęto dolną wartość`);
  const item = { name: cleanName, amount, original, status: notes.length ? 'approx' : 'ok', note: notes.join('; ') };
  // Miara domowa (sztuki, kromki, łyżki…) z PDF - trafia do opisu przepisu, a ilość zostaje w g/ml.
  const measure = household || (unit.approx ? `${cleanImportLine(quantity)} ${unitWord}` : '');
  if (measure) item.household = measure;
  return item;
}

// „2 kromki”, „1/2 łyżki”, „1 sztuka” - ale nie „200 ml” ani „50 g”.
function householdMeasure(text) {
  const measure = cleanImportLine(text);
  const word = measure.match(/(\p{L}+)\.?$/u)?.[1];
  if (!word) return '';
  const unit = findImportUnit(word);
  return unit && !unit.approx && unit.unit !== 'szt.' ? '' : measure;
}

// Jedna linia składnika z PDF -> { name, amount, original, status: ok|approx|invalid, note }.
function parseIngredientText(raw) {
  const original = cleanImportLine(raw);
  const line = original
    .replace(/^(?:[•▪●◦·\-–—*+✓✔□☐]\s*|\d+[.)]\s+)/, '')
    .replace(/[;,.]$/, '')
    .trim();
  const invalid = note => ({ name: cleanIngredientName(line.replace(/\s*[-–—:]\s*$/, '')), amount: '', original, status: 'invalid', note });
  if (!line) return invalid('pusta linia');

  // Gramatura w nawiasie jest najdokładniejsza, np. „banan - 1 szt. (120 g)”.
  const metric = line.match(/\(\s*(?:ok\.?\s*|około\s*)?(\d+(?:[.,]\d+)?)\s*(g|gr|dag|dkg|kg|ml|l)\.?\s*\)/i);
  if (metric) {
    // Przy gramaturze w nawiasie miara domowa za myślnikiem jest zbędna, nawet nieznana („- 2/3 ząbka”, „- 1/5 kostki”).
    const householdPattern = new RegExp(`\\s+[-–—:]\\s*(${QUANTITY_SOURCE}(?:\\s*[\\p{L}]+\\.?)?)\\s*$`, 'u');
    const withMetricRemoved = line.replace(metric[0], ' ');
    const household = householdMeasure(withMetricRemoved.match(householdPattern)?.[1] || '');
    const withoutHousehold = withMetricRemoved.replace(householdPattern, '');
    const item = buildIngredient(original, stripQuantities(withoutHousehold), metric[1], metric[2], household);
    if (item) return item;
  }

  const separated = line.match(/^(.+?)(?:\s+[-–—]\s+|\s*:\s+|\s*[-–—]\s*(?=\d))(.+)$/);
  if (separated) {
    if (/do smaku|według uznania|wg uznania/i.test(separated[2])) return invalid('ilość „do smaku” - podaj ilość lub usuń składnik');
    const unitAlone = separated[2].match(/^([\p{L}]+\.?)$/u);
    if (unitAlone && findImportUnit(unitAlone[1])) {
      const item = buildIngredient(original, separated[1], '1', unitAlone[1]);
      if (item) return item;
    }
    const amountMatch = separated[2].match(new RegExp(`^(${QUANTITY_SOURCE})\\s*([\\p{L}]+\\.?)?$`, 'u'));
    if (amountMatch) {
      const unitWord = amountMatch[2] || '';
      if (unitWord && !findImportUnit(unitWord)) return invalid(`nieznana jednostka „${unitWord}”`);
      const item = buildIngredient(original, separated[1], amountMatch[1], unitWord);
      if (item) return item;
    }
  }

  const leading = line.match(new RegExp(`^(${QUANTITY_SOURCE})\\s*([\\p{L}]+\\.?)?\\s+(.+)$`, 'u'));
  if (leading) {
    const unitWord = leading[2] || '';
    if (unitWord && findImportUnit(unitWord)) {
      const item = buildIngredient(original, leading[3], leading[1], unitWord);
      if (item) return item;
    } else {
      const item = buildIngredient(original, `${unitWord} ${leading[3]}`, leading[1], '');
      if (item) return item;
    }
  }

  const trailing = line.match(new RegExp(`^(.+?)[\\s,]+(${QUANTITY_SOURCE})\\s*([\\p{L}]+\\.?)?$`, 'u'));
  if (trailing && (!trailing[3] || findImportUnit(trailing[3]))) {
    const item = buildIngredient(original, trailing[1], trailing[2], trailing[3] || '');
    if (item) return item;
  }

  const unitOnly = line.match(/^(szczypta|szczypty|garść|garsc)\s+(.+)$/i);
  if (unitOnly) {
    const item = buildIngredient(original, unitOnly[2], '1', unitOnly[1]);
    if (item) return item;
  }

  return invalid(/do smaku|według uznania|wg uznania/i.test(line) ? 'ilość „do smaku” - podaj ilość lub usuń składnik' : 'brak ilości w g, kg, ml, l lub szt.');
}

// ---------- Kalorie, makro, porcje ----------

const NUMBER_SOURCE = '(\\d+(?:[.,]\\d+)?)';

function firstNumber(text, patterns, accept = () => true) {
  for (const pattern of patterns) {
    const match = text.match(pattern);
    const value = match ? Number(match[1].replace(',', '.')) : NaN;
    if (Number.isFinite(value) && accept(value)) return value;
  }
  return null;
}

function extractNutrition(text) {
  const folded = foldPolish(text);
  const result = {};
  const calories = firstNumber(folded, [
    new RegExp(`${NUMBER_SOURCE}\\s*kcal[^\\n\\d]{0,25}porcj`),
    new RegExp(`porcj[^\\n\\d]{0,25}${NUMBER_SOURCE}\\s*kcal`),
    new RegExp(`${NUMBER_SOURCE}\\s*kcal`),
    new RegExp(`(?:kalorie|kalorycznosc|energia|wartosc energetyczna)\\s*[:=\\-–]?\\s*${NUMBER_SOURCE}(?![\\d.,]|\\s*kj)`)
  ]);
  if (calories !== null) {
    result.calories = Math.round(calories);
    if (firstNumber(folded, [new RegExp(`${NUMBER_SOURCE}\\s*kcal[^\\n\\d]{0,25}porcj`), new RegExp(`porcj[^\\n\\d]{0,25}${NUMBER_SOURCE}\\s*kcal`)]) === calories) {
      result.caloriesPerPortion = true;
    }
  } else {
    const kilojoules = firstNumber(folded, [new RegExp(`${NUMBER_SOURCE}\\s*kj\\b`)]);
    if (kilojoules !== null) result.calories = Math.round(kilojoules / 4.184);
  }

  const macro = (words, letter) => firstNumber(folded, [
    new RegExp(`(?:^|[^a-z])(?:${words})\\s*[:=\\-–]?\\s*${NUMBER_SOURCE}\\s*g(?![a-z])`),
    new RegExp(`${NUMBER_SOURCE}\\s*g\\s+(?:${words})`),
    // „B: 20 g” albo „B o.: 20g” (białko ogółem) w eksportach z programów dietetycznych.
    new RegExp(`(?:^|[^a-z])${letter}(?:\\s*o\\.)?\\s*[:=]\\s*${NUMBER_SOURCE}\\s*(?:g(?![a-z]))?`)
  ]);
  const protein = macro('bialko|bialka', 'b');
  const fat = macro('tluszcze|tluszczu|tluszcz|tluszczow', 't');
  const carbs = macro('weglowodany|weglowodanow|wegle', 'w');
  if (protein !== null) result.protein = protein;
  if (fat !== null) result.fat = fat;
  if (carbs !== null) result.carbs = carbs;

  const portions = firstNumber(folded, [
    /(?:porcj[aei]|porcji|ilosc porcji|liczba porcji)\s*[:=\-–]?\s*(\d+)/,
    /(?:^|[^\d])(\d+)\s*porcj/,
    /(?:dla|na)\s+(\d+)\s*(?:os|osob)/
  ], value => value >= 1 && value <= 20);
  if (portions !== null) result.portions = portions;
  return result;
}

// ---------- Podział na przepisy ----------

function median(values) {
  const sorted = values.filter(value => value > 0).sort((a, b) => a - b);
  return sorted.length ? sorted[Math.floor(sorted.length / 2)] : 0;
}

function findTitleIndex(lines, from, to, bodySize) {
  if (bodySize) {
    for (let i = to - 1; i >= Math.max(from, to - 8); i--) {
      if (lines[i].size >= bodySize * 1.15 && isTitleCandidate(lines[i].text)) return i;
    }
  }
  for (let i = to - 1; i >= Math.max(from, to - 6); i--) {
    if (isTitleCandidate(lines[i].text)) return i;
  }
  return -1;
}

function joinParagraphs(lines) {
  const paragraphs = [];
  lines.forEach(line => {
    const text = cleanImportLine(line);
    if (!text) return;
    const startsNew = !paragraphs.length || /^(?:\d+[.)]|krok\s*\d+|[•▪●\-–—*+])/i.test(text) || /[.!?:]$/.test(paragraphs[paragraphs.length - 1]);
    if (startsNew) paragraphs.push(text.replace(/^[•▪●*+]\s*/, ''));
    else paragraphs[paragraphs.length - 1] += ` ${text}`;
  });
  return paragraphs.join('\n');
}

function parseImportedReplacements(lines) {
  const text = lines
    .map(line => cleanImportLine(line)
      .replace(/^[•▪●\-–—*+]\s*/, '')
      .replace(/\s*(?:→|->|=>|:|można zastąpić|mozna zastapic|zamiennie)\s*/i, ' - '))
    .filter(Boolean)
    .join('\n');
  return parseReplacements(text)
    .map(item => ({ ingredient: cleanIngredientName(item.ingredient), options: item.options.flatMap(option => option.split(/\s+lub\s+|\s+albo\s+/)).map(option => option.trim()).filter(Boolean) }))
    .filter(item => item.ingredient && item.options.length);
}

function looksLikeSentence(text) {
  return text.length > 60 && (/[.!?]$/.test(text) || /\.\s+\p{Lu}/u.test(text));
}

const PAREN_ONLY_PATTERN = /^\([^()]*\)$/;

// „Owsianka z kiwi (E: 413kcal, B o.: 28g …) 1 porcja” -> { title: 'Owsianka z kiwi', meta: '(E: …)', tail: '1 porcja' }.
function splitTitleMeta(text) {
  const line = cleanImportLine(text);
  const index = line.search(/\s*\([^()]*\d\s*(?:kcal|kj)/i);
  if (index <= 0) return { title: line, meta: '', tail: '' };
  const rest = line.slice(index);
  const close = rest.indexOf(')');
  return {
    title: line.slice(0, index).trim(),
    meta: (close === -1 ? rest : rest.slice(0, close + 1)).trim(),
    tail: close === -1 ? '' : rest.slice(close + 1).trim()
  };
}

// Tytuł przepisu lub produktu z wartościami odżywczymi w nawiasie (bez etykiet posiłków i nagłówków dni).
function isRecipeAnchor(text) {
  const folded = foldPolish(cleanImportLine(text));
  if (mealTypeFromLabel(text) || DAY_HEADING_PATTERN.test(folded) || detectImportHeading(text)) return false;
  const { title, meta } = splitTitleMeta(text);
  return Boolean(meta) && title.length >= 3 && title.length <= 80 && /\p{L}{2}/u.test(title);
}

function parseRecipeBlock(lines, titleIndex, mealType) {
  const sections = { header: [], ingredients: [], steps: [], replacements: [], nutrition: [], headings: [] };
  const hasIngredientsHeading = lines.some(line => detectImportHeading(line.text)?.section === 'ingredients');
  let current = hasIngredientsHeading ? 'header' : 'auto';
  let explicitSteps = false;
  let lastAutoTarget = null;
  let type = mealType;

  lines.forEach((line, index) => {
    if (index <= titleIndex && !(index < titleIndex && mealTypeFromLabel(line.text))) return;
    if (DAY_HEADING_PATTERN.test(foldPolish(cleanImportLine(line.text)))) return;
    const heading = detectImportHeading(line.text);
    if (heading) {
      current = heading.section;
      if (current === 'steps') explicitSteps = true;
      if (heading.rest) sections[current].push(heading.rest);
      else sections.headings.push(line.text);
      return;
    }
    const labelType = mealTypeFromLabel(line.text);
    if (labelType && (current === 'header' || current === 'auto')) {
      type = type || labelType;
      return;
    }
    if (current === 'auto') {
      const parsed = parseIngredientText(line.text);
      // Gramatura złamana do nowej linii, np. „masło - 1 i 1/2 łyżki” + „(30g)”.
      const continuation = lastAutoTarget === 'ingredients' && PAREN_ONLY_PATTERN.test(cleanImportLine(line.text));
      const target = continuation || (parsed.status !== 'invalid' && line.text.length <= 70) ? 'ingredients' : 'steps';
      sections[target].push(line.text);
      lastAutoTarget = target;
      return;
    }
    if (current === 'ingredients' && !explicitSteps && looksLikeSentence(line.text) && parseIngredientText(line.text).status === 'invalid') {
      current = 'steps';
    }
    sections[current].push(line.text);
  });

  // Długa nazwa składnika bywa złamana na dwie linie - w liście z punktorami doklejamy kontynuację bez punktora.
  const BULLET = /^[•▪●◦·\-–—*+✓✔]/;
  const ingredientLines = [];
  let previousHadBullet = false;
  sections.ingredients.forEach(text => {
    const hasBullet = BULLET.test(text);
    const previous = ingredientLines[ingredientLines.length - 1];
    const continuation = previous !== undefined
      && (PAREN_ONLY_PATTERN.test(cleanImportLine(text)) || (previousHadBullet
        && !hasBullet
        && /^\p{Ll}/u.test(text)
        && (parseIngredientText(previous).status === 'invalid' || parseIngredientText(text).status === 'invalid')));
    if (continuation) {
      ingredientLines[ingredientLines.length - 1] = `${previous} ${text}`;
    } else {
      ingredientLines.push(text);
      previousHadBullet = hasBullet;
    }
  });

  const titleParts = titleIndex >= 0 ? splitTitleMeta(lines[titleIndex].text) : { title: '', meta: '', tail: '' };
  const title = titleParts.title.replace(/^[#*\s]+/, '');
  const titleNutrition = extractNutrition([titleParts.meta, titleParts.tail].join(' '));
  const metaText = [...sections.header, ...sections.headings, ...sections.nutrition].join('\n');
  const nutrition = { ...extractNutrition(metaText), ...titleNutrition };
  const fallbackNutrition = extractNutrition([...sections.header, ...sections.nutrition, ...sections.steps].join('\n'));
  const introLines = sections.header.filter(text => !META_LINE_PATTERN.test(foldPolish(text)));
  const guessedType = guessRecipeType(title) || guessRecipeType(lines.map(line => line.text).join(' '));
  const confidences = lines.map(line => line.confidence).filter(value => Number.isFinite(value));
  let ingredients = ingredientLines.map(parseIngredientText);
  // Sam produkt w jadłospisie, np. „Banan (E: 233kcal …) 2 sztuki (240g)” - ilość stoi za nawiasem.
  if (!ingredients.length && title && titleParts.tail) {
    const product = parseIngredientText(`${title} - ${titleParts.tail}`);
    if (product.status !== 'invalid') ingredients = [product];
  }

  const steps = joinParagraphs([...introLines, ...sections.steps]);
  const measures = ingredients.filter(item => item.household).map(item => `• ${item.name} – ${item.household} (${item.amount})`);
  const draft = {
    name: title,
    type: type || guessedType || 'obiad',
    calories: nutrition.calories ?? fallbackNutrition.calories ?? 0,
    description: measures.length ? `${steps ? `${steps}\n\n` : ''}Miary domowe:\n${measures.join('\n')}` : steps,
    ingredients,
    replacements: parseImportedReplacements(sections.replacements),
    portions: nutrition.portions ?? fallbackNutrition.portions ?? 1,
    meta: {
      typeSource: type ? 'label' : guessedType ? 'keywords' : 'default',
      caloriesFound: (nutrition.calories ?? fallbackNutrition.calories) !== undefined,
      caloriesPerPortion: Boolean(nutrition.calories !== undefined ? nutrition.caloriesPerPortion : fallbackNutrition.caloriesPerPortion),
      sourceText: lines.map(line => line.text).join('\n'),
      pages: [...new Set(lines.map(line => line.page).filter(Boolean))],
      ocr: lines.some(line => line.ocr),
      ocrConfidence: confidences.length ? Math.round(confidences.reduce((sum, value) => sum + value, 0) / confidences.length) : null
    }
  };
  MACRO_FIELDS.forEach(field => {
    const value = nutrition[field] ?? fallbackNutrition[field];
    if (value !== undefined) draft[field] = value;
  });
  return draft;
}

// Sekcje na końcu jadłospisu, które nie są przepisami (np. zbiorcza lista zakupów).
const END_SECTION_PATTERN = /^(?:wykorzystane produkty|lista zakupow|lista produktow)(?:\s|:|$)/;
const TITLE_TAIL_PATTERN = /\s+(\d+(?:\s+i\s+\d+\/\d+|\/\d+|[.,]\d+)?\s+\p{L}+\.?(?:\s*\([^()]*\))?)$/u;

// Długi tytuł z wartościami odżywczymi bywa złamany: „… (E: 411kcal, … W o.:” + „54.69g)”.
// Dopisek po prawej („1 porcja”) trafia do pierwszej linii, więc przenosimy go za domknięty nawias.
function mergeWrappedTitles(lines) {
  const count = (text, char) => text.split(char).length - 1;
  const result = [];
  for (let i = 0; i < lines.length; i++) {
    let line = lines[i];
    for (let k = 0; k < 2 && i + 1 < lines.length; k++) {
      const next = lines[i + 1];
      const open = /\d\s*kcal/i.test(line.text) && count(line.text, '(') > count(line.text, ')');
      if (!open || !next.text.includes(')') || next.text.length > 40 || next.page !== line.page) break;
      const tail = line.text.match(TITLE_TAIL_PATTERN);
      const head = tail ? line.text.slice(0, tail.index) : line.text;
      line = { ...line, text: `${head} ${next.text}${tail ? ` ${tail[1]}` : ''}` };
      i++;
    }
    result.push(line);
  }
  return result;
}

// Jadłospis bez nagłówków „Składniki”: każdy tytuł z wartościami odżywczymi zaczyna nowy przepis,
// a typ posiłku pochodzi z poprzedzającej etykiety („II śniadanie (E: …)”).
function splitRecipesByAnchors(lines, anchors) {
  const blocks = [];
  let mealType = null;
  lines.forEach((line, index) => {
    const folded = foldPolish(line.text);
    if (DAY_HEADING_PATTERN.test(folded)) mealType = null;
    mealType = mealTypeFromLabel(line.text) || mealType;
    if (!anchors.includes(index)) return;
    const lower = blocks.length ? blocks[blocks.length - 1].anchor + 1 : 0;
    let start = index;
    while (start > lower && (mealTypeFromLabel(lines[start - 1].text) || DAY_HEADING_PATTERN.test(foldPolish(lines[start - 1].text)))) start--;
    blocks.push({ anchor: index, start, mealType });
  });
  return blocks.map((block, k) => {
    const end = k + 1 < blocks.length ? blocks[k + 1].start : lines.length;
    return parseRecipeBlock(lines.slice(block.start, end), block.anchor - block.start, block.mealType);
  });
}

// lines: [{ text, size, page, ocr?, confidence? }] -> lista szkiców przepisów (jeden PDF może zawierać wiele przepisów).
function parseRecipesFromLines(lines) {
  let clean = (lines || []).map(line => ({ ...line, text: cleanImportLine(line.text) })).filter(line => line.text);
  let endIndex = clean.findIndex(line => END_SECTION_PATTERN.test(foldPolish(line.text)));
  if (endIndex !== -1) {
    // Na stronie z listą zakupów tekst bywa zapisany przed jej nagłówkiem (np. nazwy działów) - pomijamy go,
    // chyba że to jeszcze koniec przepisu (zdania, nagłówki sekcji, tytuły).
    const pageStart = clean.findIndex(line => line.page === clean[endIndex].page);
    const before = clean.slice(pageStart, endIndex);
    const recipeText = before.some(line => /[.!?]$/.test(line.text) || detectImportHeading(line.text) || isRecipeAnchor(line.text) || mealTypeFromLabel(line.text));
    if (pageStart !== -1 && !recipeText) endIndex = pageStart;
    clean = clean.slice(0, endIndex);
  }
  clean = mergeWrappedTitles(clean);
  if (!clean.length) return [];
  const bodySize = median(clean.map(line => line.size || 0));
  const headings = clean.map((line, index) => (detectImportHeading(line.text)?.section === 'ingredients' ? index : -1)).filter(index => index >= 0);
  const anchors = clean.map((line, index) => (isRecipeAnchor(line.text) ? index : -1)).filter(index => index >= 0);

  if (anchors.length >= 2 || (anchors.length && !headings.length)) {
    return splitRecipesByAnchors(clean, anchors).filter(draft => draft.name);
  }

  if (!headings.length) {
    const topTitle = findTitleIndex(clean, 0, Math.min(clean.length, 6), bodySize);
    const titleIndex = topTitle >= 0 ? topTitle : clean.findIndex(line => isTitleCandidate(line.text));
    const draft = parseRecipeBlock(clean, titleIndex, null);
    return draft.ingredients.length || draft.name ? [draft] : [];
  }

  const starts = headings.map((heading, k) => {
    const lower = k === 0 ? 0 : headings[k - 1] + 1;
    const titleIndex = findTitleIndex(clean, lower, heading, bodySize);
    let start = titleIndex >= 0 ? titleIndex : heading;
    let mealType = null;
    for (let i = start - 1; i >= Math.max(lower, start - 2); i--) {
      const labelType = mealTypeFromLabel(clean[i].text);
      if (labelType) {
        mealType = labelType;
        start = i;
        break;
      }
    }
    return { start, titleIndex, mealType };
  });

  return starts.map((block, k) => {
    const end = k + 1 < starts.length ? starts[k + 1].start : clean.length;
    const blockLines = clean.slice(block.start, end);
    const titleIndex = block.titleIndex >= 0 ? block.titleIndex - block.start : -1;
    return parseRecipeBlock(blockLines, titleIndex, block.mealType);
  });
}

// ---------- Weryfikacja i zapis ----------

function isValidIngredientAmount(amount) {
  const parsed = parseShoppingAmount(amount);
  return Boolean(parsed.unit) && Number.isFinite(parsed.quantity) && parsed.quantity > 0;
}

// Zwraca listę problemów { level: error|warning|info, field, index?, message }. Błędy blokują zapis przepisu.
function verifyRecipeDraft(draft, existingRecipes = []) {
  const issues = [];
  const add = (level, field, message, index) => issues.push(index === undefined ? { level, field, message } : { level, field, index, message });
  const name = cleanImportLine(draft.name);

  if (!name) add('error', 'name', 'Brak nazwy przepisu.');
  else if (existingRecipes.some(recipe => sameRecipeName(recipe, name))) add('error', 'name', `Przepis „${name}” już jest w bazie - zmień nazwę albo pomiń ten przepis.`);
  else if (name.length > 60) add('warning', 'name', 'Nazwa jest bardzo długa - możliwe, że zawiera fragment opisu.');

  const ingredients = draft.ingredients || [];
  if (!ingredients.length) add('error', 'ingredients', 'Brak składników - dodaj co najmniej jeden.');
  ingredients.forEach((item, index) => {
    const label = `Składnik ${index + 1}${item.name ? ` („${item.name}”)` : ''}`;
    if (!cleanImportLine(item.name)) add('error', 'ingredients', `${label}: brak nazwy.`, index);
    else if (!isValidIngredientAmount(item.amount)) add('error', 'ingredients', `${label}: ${item.note && item.status === 'invalid' ? item.note : 'podaj ilość w g, kg, ml, l lub szt.'}`, index);
    else if (item.status === 'approx') add('warning', 'ingredients', `${label}: przeliczono w przybliżeniu - ${item.note}.`, index);
    if (isMilkWithoutFat(item.name)) add('error', 'ingredients', `${label}: podaj procent tłuszczu, np. „mleko 2% tłuszczu”.`, index);
    if (item.name && item.name.length > 50) add('warning', 'ingredients', `${label}: długa nazwa - możliwe, że to fragment opisu.`, index);
  });
  const keys = ingredients.map(item => ingredientKey(item.name)).filter(Boolean);
  const repeated = [...new Set(keys.filter((key, index) => keys.indexOf(key) !== index))];
  if (repeated.length) add('warning', 'ingredients', `Powtórzone składniki: ${repeated.join(', ')} - sprawdź, czy to nie podwójny odczyt.`);

  const calories = Number(draft.calories);
  if (!Number.isFinite(calories) || calories < 0) add('error', 'calories', 'Kalorie muszą być liczbą większą lub równą 0.');
  else if (calories === 0) add('warning', 'calories', 'Brak kalorii - uzupełnij wartość na porcję.');
  else if (calories < 20 || calories > 2500) add('warning', 'calories', `Nietypowa wartość ${calories} kcal - sprawdź, czy dotyczy jednej porcji.`);

  const macros = MACRO_FIELDS.map(field => Number(draft[field]));
  const invalidMacro = MACRO_FIELDS.some(field => {
    const raw = draft[field];
    if (raw === undefined || raw === null || raw === '') return false;
    return !Number.isFinite(Number(raw)) || Number(raw) < 0;
  });
  if (invalidMacro) add('error', 'macros', 'Makroskładniki muszą być liczbami większymi lub równymi 0.');
  if (macros.every(value => Number.isFinite(value) && value > 0) && calories > 0) {
    const estimated = Math.round(macros[0] * 4 + macros[1] * 9 + macros[2] * 4);
    if (Math.abs(estimated - calories) / calories > 0.2) {
      add('warning', 'macros', `Makro daje ok. ${estimated} kcal, a podano ${calories} kcal - sprawdź odczyt liczb.`);
    }
  }

  if (Number(draft.portions) > 1) {
    add('warning', 'portions', draft.meta?.caloriesPerPortion
      ? `Przepis jest na ${draft.portions} porcje, a kalorie w PDF podano na porcję. Użyj „Przelicz na 1 porcję”, aby podzielić ilości składników (kalorie i makro zostaną bez zmian).`
      : `Przepis jest na ${draft.portions} porcje - planer liczy kalorie i składniki na 1 porcję. Użyj „Przelicz na 1 porcję”, jeśli wartości dotyczą całości.`);
  }
  if (draft.meta?.typeSource === 'default') add('warning', 'type', 'Nie rozpoznano typu posiłku - ustawiono „obiad”.');
  else if (draft.meta?.typeSource === 'keywords') add('info', 'type', `Typ posiłku („${recipeTypeLabel(draft.type)}”) odgadnięto z nazwy - sprawdź.`);
  if (!cleanImportLine(draft.description)) add('info', 'description', 'Brak opisu przygotowania.');
  if (draft.meta?.ocr) {
    const confidence = draft.meta.ocrConfidence;
    add(confidence !== null && confidence < 80 ? 'warning' : 'info', 'ocr', `Tekst odczytany przez OCR${confidence !== null ? ` (pewność ${confidence}%)` : ''} - porównaj liczby z oryginałem.`);
  }
  return issues;
}

// Dzieli ilości (oraz kalorie i makro, jeśli PDF nie podał ich na porcję) przez liczbę porcji.
function scaleRecipeDraft(draft, portions) {
  const count = Number(portions);
  if (!Number.isFinite(count) || count <= 1) return draft;
  const nutritionPerPortion = Boolean(draft.meta?.caloriesPerPortion);
  const scaled = {
    ...draft,
    portions: 1,
    calories: nutritionPerPortion ? draft.calories : Math.round((Number(draft.calories) || 0) / count),
    ingredients: (draft.ingredients || []).map(item => (isValidIngredientAmount(item.amount)
      ? { ...item, amount: scaleIngredientAmount(item.amount, 1 / count) }
      : item))
  };
  if (nutritionPerPortion) return scaled;
  MACRO_FIELDS.forEach(field => {
    if (Number(draft[field]) > 0) scaled[field] = Math.round((Number(draft[field]) / count) * 10) / 10;
  });
  return scaled;
}

// Szkic po weryfikacji -> przepis w formacie bazy (taki sam jak pliki w app/data).
function draftToRecipe(draft, now = new Date().toISOString()) {
  const recipe = {
    name: cleanImportLine(draft.name),
    type: draft.type,
    calories: Math.round(Number(draft.calories) || 0),
    description: String(draft.description || '').trim(),
    ingredients: (draft.ingredients || []).map(item => {
      const parsed = parseShoppingAmount(item.amount);
      return { name: canonicalIngredientName(item.name), amount: formatShoppingQuantity(parsed.quantity, parsed.unit) };
    }),
    replacements: (draft.replacements || []).filter(item => item.ingredient && item.options?.length)
  };
  MACRO_FIELDS.forEach(field => {
    const value = Number(draft[field]);
    if (Number.isFinite(value) && value > 0) recipe[field] = Math.round(value * 10) / 10;
  });
  recipe.createdAt = now;
  recipe.updatedAt = now;
  return recipe;
}

const RECIPE_TYPES = ['śniadanie', 'lunch', 'obiad', 'kolacja', 'deser', 'napój'];

// Przepis z bazy lub pliku JSON -> szkic edytora (ten sam format co szkice z PDF).
function recipeToDraft(recipe, meta = {}) {
  const draft = {
    name: cleanImportLine(recipe?.name),
    type: RECIPE_TYPES.includes(recipe?.type) ? recipe.type : 'obiad',
    calories: Math.max(0, Number(recipe?.calories) || 0),
    description: String(recipe?.description || ''),
    ingredients: (Array.isArray(recipe?.ingredients) ? recipe.ingredients : [])
      .filter(item => item && (item.name || item.amount))
      .map(item => ({ name: String(item.name || ''), amount: String(item.amount || ''), original: '', status: 'ok', note: '' })),
    replacements: (Array.isArray(recipe?.replacements) ? recipe.replacements : [])
      .filter(item => item?.ingredient)
      .map(item => ({ ingredient: String(item.ingredient), options: (Array.isArray(item.options) ? item.options : []).map(String) })),
    portions: 1,
    meta
  };
  MACRO_FIELDS.forEach(field => {
    if (Number(recipe?.[field]) > 0) draft[field] = Number(recipe[field]);
  });
  return draft;
}

// Plik JSON z przepisem (lub listą przepisów) -> { recipes, invalid } - pomija wpisy bez nazwy.
function parseRecipeJson(text) {
  let parsed;
  try {
    parsed = JSON.parse(String(text || '').replace(/^\uFEFF/, ''));
  } catch {
    return { recipes: [], invalid: 1 };
  }
  const list = Array.isArray(parsed) ? parsed : [parsed];
  const recipes = list.filter(item => item && typeof item === 'object' && !Array.isArray(item) && cleanImportLine(item.name));
  return { recipes, invalid: list.length - recipes.length };
}

// ---------- Folder app/data/pdf ----------

// Stan folderu PDF (plik odczytane-pdf.json): { lastScan, files: [{ name, size, lastModified, readAt, recipes }] }.
function parsePdfScanState(text) {
  try {
    const parsed = JSON.parse(String(text || '').replace(/^\uFEFF/, '').trim() || '{}');
    const files = Array.isArray(parsed?.files) ? parsed.files.filter(item => item && typeof item.name === 'string' && item.name) : [];
    return { lastScan: Number.isFinite(Date.parse(parsed?.lastScan || '')) ? parsed.lastScan : null, files };
  } catch {
    return { lastScan: null, files: [] };
  }
}

function pdfFileKey(name) {
  return String(name || '').normalize('NFC').toLocaleLowerCase('pl-PL');
}

// files: [{ name, size, lastModified (ms) }]. Plik jest nowy, jeśli nie ma go na liście odczytanych,
// a zmieniony, jeśli jest na liście, ale zmodyfikowano go po ostatnim skanowaniu folderu.
function findNewPdfFiles(files, state) {
  const known = new Set((state?.files || []).map(item => pdfFileKey(item.name)));
  const lastScan = Date.parse(state?.lastScan || '');
  return (files || [])
    .filter(file => /\.pdf$/i.test(file?.name || ''))
    .map(file => {
      if (!known.has(pdfFileKey(file.name))) return { ...file, reason: 'new' };
      if (Number.isFinite(lastScan) && Number(file.lastModified) > lastScan) return { ...file, reason: 'changed' };
      return null;
    })
    .filter(Boolean)
    .sort((a, b) => a.name.localeCompare(b.name, 'pl'));
}

// read - pliki przejrzane do końca (trafiają na listę); unfinished - usuwane z listy, aby wróciły przy następnym skanowaniu.
function recordPdfScan(state, scanTime, read = [], unfinished = []) {
  const replaced = new Set([...read, ...unfinished].map(item => pdfFileKey(item.name)));
  const files = (state?.files || []).filter(item => !replaced.has(pdfFileKey(item.name)));
  read.forEach(item => {
    const modified = Number(item.lastModified);
    files.push({
      name: item.name,
      size: Number(item.size) || 0,
      lastModified: Number.isFinite(modified) ? new Date(modified).toISOString() : null,
      readAt: scanTime,
      recipes: Number(item.recipes) || 0
    });
  });
  files.sort((a, b) => a.name.localeCompare(b.name, 'pl'));
  return { lastScan: scanTime, files };
}
