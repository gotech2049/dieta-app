// Eksport do Excela dla dietetyka: układ jak w arkuszu „Monitorowanie postępów”, ale bez zdjęcia i bez dwóch kolumn, w których było.
// Plik budujemy ręcznie (zip bez kompresji + XML), więc nie potrzeba żadnej biblioteki.

const DIET_TRAININGS = [
  ['strength', 'TRENING SIŁOWY'],
  ['cardio', 'TRENING CARDIO'],
  ['interval', 'TRENING INTERWAŁOWY'],
  ['sport', 'ZAJĘCIA ZORGANIZOWANE'],
  ['other', 'INNE (NP. SPACERY)'] // tego wiersza nie ma w arkuszu dietetyka
];
const DIET_MIN_WEEKS = 12;

// Style komórek (indeksy w cellXfs poniżej).
const DIET_STYLE = { header: 1, green: 2, yellow: 3, blue: 4, date: 5, orange: 6, red: 7, text: 8, blueInt: 9, blueText: 10, number: 11, integer: 12 };

const dietColName = n => {
  let name = '';
  for (let x = n; x > 0; x = Math.floor((x - 1) / 26)) name = String.fromCharCode(65 + ((x - 1) % 26)) + name;
  return name;
};
const dietAddDays = (key, days) => {
  const date = parseDay(key);
  date.setDate(date.getDate() + days);
  return dayKey(date);
};
const dietWeeksBetween = (fromKey, toKey) => Math.round((parseDay(toKey) - parseDay(fromKey)) / (7 * 86400000));
const dietInWeek = (key, start) => key >= start && key <= dietAddDays(start, 6);
// Excel liczy daty jako dni od 1899-12-30.
const dietSerial = key => Math.round(Date.UTC(...key.split('-').map((part, i) => i === 1 ? Number(part) - 1 : Number(part))) / 86400000) + 25569;
const dietRound = value => Number(value.toFixed(2));
const dietAge = (birthDate, today) => Number(today.slice(0, 4)) - Number(birthDate.slice(0, 4)) - (today.slice(5) < birthDate.slice(5) ? 1 : 0);

// Dzień, od którego domyślnie liczymy tygodnie: pierwszy pomiar.
const dietFirstDay = (circumferences, weights) => [...circumferences, ...weights].map(item => item.date).sort()[0] || dayKey(new Date());

// Treningi jednej kategorii w tygodniu: wpisane w module „Dla dietetyka”, ale nie mniej niż dodanych ręcznie w module Treningi.
// kind to opis, np. „bieganie, rower”: wpisany albo z opisów treningów dodanych ręcznie.
function weekTraining(type, monday, trainings, summaries) {
  const added = trainings.filter(t => reportCategory(t.type) === type && isDay(t.date) && dietInWeek(t.date, monday));
  const { count = 0, minutes = 0, kind = '' } = summaries.find(item => item.date === monday)?.[type] || {};
  return {
    count: Math.max(count, added.length),
    minutes: Math.max(minutes, added.reduce((sum, item) => sum + trainingMinutes(item), 0)),
    kind: kind || uniqueNames(added.map(item => item.description || ''))
  };
}

// Nazwy bez powtórzeń, po przecinku.
const uniqueNames = names => [...new Map(names.map(name => name.replace(/\s+/g, ' ').trim()).filter(Boolean).map(name => [name.toLowerCase(), name])).values()]
  .join(', ').slice(0, REPORT_KIND_LENGTH);

// W którejś kategorii podano tylko część z trzech rzeczy: opis, ile razy, czas.
const isTrainingPartial = (monday, trainings, summaries) => REPORT_TRAININGS.some(type => {
  const { count, minutes, kind } = weekTraining(type, monday, trainings, summaries);
  const given = [count, minutes, kind].filter(Boolean).length;
  return given > 0 && given < 3;
});

// Treningi z tygodnia są podane: wpisane, dodane ręcznie albo zaznaczone „Bez treningów”.
const hasWeekTraining = (monday, trainings, summaries) => REPORT_TRAININGS.some(type => {
  const { count, minutes } = weekTraining(type, monday, trainings, summaries);
  return count || minutes;
});
const isWeekWithoutTraining = (monday, trainings, summaries) => !hasWeekTraining(monday, trainings, summaries) && summaries.some(item => item.date === monday && item.none);

// Zwraca tabelę komórek: { cells: {'A1': {v, f, s}}, merges, widths, heights, lastCol }.
// Tydzień pomiaru początkowego to tydzień 0, a następny (od poniedziałku) to tydzień 1.
function buildDietitianSheet({ circumferences = [], weights = [], trainings = [], notes = [], summaries = [], profile = null, person = {}, today = dayKey(new Date()), start }) {
  const fields = Object.keys(CIRCUMFERENCE_LABELS);
  const from = start || dietFirstDay(circumferences, weights);
  const inScope = item => isDay(item.date) && item.date >= from && item.date <= today;
  const circ = byDate(circumferences.filter(c => inScope(c) && fields.some(f => c[f])));
  const wts = byDate(weights.filter(w => inScope(w) && w.value > 0));
  const trs = trainings.filter(inScope);
  const events = notes.filter(n => inScope(n) && noteEvents(n).length);
  const baseStart = weekOf(from).start;
  const lastDate = [from, ...[...circ, ...wts, ...trs, ...events, ...summaries.filter(inScope)].map(item => item.date)].sort().pop();
  const weekCount = Math.max(DIET_MIN_WEEKS, dietWeeksBetween(baseStart, weekOf(lastDate).start));
  const lastCol = 2 + weekCount;
  const cells = {};
  const merges = [];
  const set = (ref, cell) => { cells[ref] = cell; };
  const L = dietColName;

  // Dane osobowe
  set('A1', { v: 'IMIĘ', s: DIET_STYLE.header });
  set('B1', { v: 'NAZWISKO', s: DIET_STYLE.header });
  set('C1', { v: 'WIEK', s: DIET_STYLE.header });
  set('D1', { v: 'WZROST', s: DIET_STYLE.header });
  set('E1', { v: 'CEL - REDUKCJA WAGI, UTRZYMANIE WAGI, BUDOWANIE MASY [WYBRAĆ JEDEN]', s: DIET_STYLE.header });
  set('A2', { v: person.firstName || '', s: DIET_STYLE.blueText });
  set('B2', { v: person.lastName || '', s: DIET_STYLE.blueText });
  set('C2', { v: profile?.birthDate ? dietAge(profile.birthDate, today) : '', s: DIET_STYLE.blueText });
  set('D2', { v: profile?.height || '', s: DIET_STYLE.blueText });
  set('E2', { v: person.goal || '', s: DIET_STYLE.blueText });
  for (let col = 6; col <= lastCol; col++) {
    set(`${L(col)}1`, { s: DIET_STYLE.header });
    set(`${L(col)}2`, { s: DIET_STYLE.blueText });
  }
  merges.push(`E1:${L(lastCol)}1`, `E2:${L(lastCol)}2`);

  // Nagłówki tygodni
  set('A3', { v: 'POMIAR OBWODÓW CIAŁA [cm]', s: DIET_STYLE.green });
  set('A4', { s: DIET_STYLE.green });
  set('B3', { v: 'POMIARY POCZĄTKOWE [cm] (TYDZIEŃ 0)', s: DIET_STYLE.green });
  set('B4', { s: DIET_STYLE.green });
  set('C3', { v: 'POMIARY W KOLEJNYCH TYGODNIACH DIETY I TRENINGÓW', s: DIET_STYLE.green });
  for (let col = 4; col <= lastCol; col++) set(`${L(col)}3`, { s: DIET_STYLE.green });
  merges.push('A3:A4', 'B3:B4', `C3:${L(lastCol)}3`);
  for (let k = 1; k <= weekCount; k++) set(`${L(2 + k)}4`, { v: `TYDZIEŃ ${k}`, s: DIET_STYLE.green });

  // Daty i obwody
  const weekStart = k => dietAddDays(baseStart, 7 * k);
  // Czego nie zmierzono, przy tym jest „brak”. Puste zostają tylko tygodnie, które jeszcze trwają albo dopiero będą. Wzory pomijają tekst.
  const noValue = (k, list) => dietAddDays(weekStart(k), 6) < today || list.some(item => dietInWeek(item.date, weekStart(k))) ? 'brak' : '';
  const noInitial = list => list.length ? 'brak' : noValue(0, list);
  // Zaznaczony „Brak pomiarów” to świadoma przerwa, więc jest napisany w całości.
  const isAway = k => isUnmeasuredWeek(weekStart(k), events, [...circ, ...wts]);
  set('A5', { v: 'DATA POMIARU', s: DIET_STYLE.yellow });
  set('B5', { v: circ[0] ? dietSerial(circ[0].date) : noInitial(circ), s: DIET_STYLE.date });
  const numbers = {}; // numbers[col][row] = wartość liczbowa, do wyliczenia wzorów
  const setNumber = (col, row, value) => {
    (numbers[col] ||= {})[row] = value;
    set(`${L(col)}${row}`, { v: value, s: DIET_STYLE.blue });
  };
  const lastInWeek = (list, start) => list.filter(item => dietInWeek(item.date, start)).at(-1);

  fields.forEach((field, i) => {
    const row = 6 + i;
    set(`A${row}`, { v: CIRCUMFERENCE_LABELS[field], s: DIET_STYLE.text });
    const initial = circ.find(c => c[field] && dietInWeek(c.date, weekOf(circ[0].date).start));
    set(`B${row}`, { v: initial ? initial[field] : noInitial(circ), s: DIET_STYLE.blue });
    if (initial) setNumber(2, row, initial[field]);
    for (let k = 1; k <= weekCount; k++) {
      const start = weekStart(k);
      const entry = circ.filter(c => c[field] && dietInWeek(c.date, start)).at(-1);
      if (entry) setNumber(2 + k, row, entry[field]);
      else set(`${L(2 + k)}${row}`, { v: isAway(k) ? 'brak' : noValue(k, circ), s: DIET_STYLE.blue });
    }
  });
  for (let k = 1; k <= weekCount; k++) {
    const entry = lastInWeek(circ, weekStart(k));
    set(`${L(2 + k)}5`, { v: entry ? dietSerial(entry.date) : isAway(k) ? NOTE_TAGS.nomeasure : noValue(k, circ), s: DIET_STYLE.date });
  }

  // Wyliczenia jak w oryginalnym arkuszu (tydzień minus poprzedni, tydzień minus początek), ale liczą się tylko obwody
  // zmierzone w obu kolumnach. Inaczej pominięta łydka wyglądałaby jak ubytek kilkudziesięciu centymetrów.
  const difference = (col, other) => {
    const rows = fields.map((field, i) => 6 + i).filter(row => numbers[col]?.[row] && numbers[other]?.[row]);
    return rows.length ? dietRound(rows.reduce((sum, row) => sum + numbers[col][row] - numbers[other][row], 0)) : '';
  };
  const differenceFormula = (col, other) => {
    const a = `${L(col)}6:${L(col)}13`;
    const b = `${other === 2 ? '$B$6:$B$13' : `${L(other)}6:${L(other)}13`}`;
    const both = `--ISNUMBER(${a}),--ISNUMBER(${b})`;
    return `IF(SUMPRODUCT(${both})>0,SUMPRODUCT(${both},${a})-SUMPRODUCT(${both},${b}),"")`;
  };
  set('A14', { v: 'TYGODNIOWY UBYTEK CENTYMETRÓW [cm]', s: DIET_STYLE.yellow });
  set('B14', { s: DIET_STYLE.yellow });
  set('A15', { v: 'CAŁKOWITY UBYTEK CENTYMETRÓW [cm]', s: DIET_STYLE.yellow });
  set('B15', { s: DIET_STYLE.yellow });
  merges.push('A14:B14', 'A15:B15');
  for (let col = 3; col <= lastCol; col++) {
    set(`${L(col)}14`, { v: difference(col, col - 1), f: differenceFormula(col, col - 1), s: DIET_STYLE.blue });
    set(`${L(col)}15`, { v: difference(col, 2), f: differenceFormula(col, 2), s: DIET_STYLE.blue });
  }

  // Waga
  set('A16', { v: 'POMIAR WAGI [KG]', s: DIET_STYLE.text });
  set('A17', { s: DIET_STYLE.text });
  set('B16', { v: wts[0] ? wts[0].value : noInitial(wts), s: DIET_STYLE.blue });
  set('B17', { s: DIET_STYLE.blue });
  if (wts[0]) numbers[2] = { ...numbers[2], 16: wts[0].value };
  for (let k = 1; k <= weekCount; k++) {
    const col = 2 + k;
    const entry = lastInWeek(wts, weekStart(k));
    if (entry) numbers[col] = { ...numbers[col], 16: entry.value };
    set(`${L(col)}16`, { v: entry ? entry.value : isAway(k) ? NOTE_TAGS.nomeasure : noValue(k, wts), s: DIET_STYLE.blue });
    set(`${L(col)}17`, { s: DIET_STYLE.blue });
  }
  set('A18', { v: 'TYGODNIOWY UBYTEK WAGI [KG]', s: DIET_STYLE.yellow });
  set('B18', { s: DIET_STYLE.yellow });
  set('A19', { v: 'CAŁKOWITY UBYTEK WAGI [KG]', s: DIET_STYLE.yellow });
  set('B19', { s: DIET_STYLE.yellow });
  merges.push('A16:A17', 'A18:B18', 'A19:B19');
  for (let col = 2; col <= lastCol; col++) merges.push(`${L(col)}16:${L(col)}17`);
  for (let k = 1; k <= weekCount; k++) {
    const col = 2 + k;
    const prev = col - 1;
    const hasWeek = numbers[col]?.[16] !== undefined;
    const hasPrev = numbers[prev]?.[16] !== undefined;
    const weekly = hasWeek && hasPrev ? dietRound(numbers[col][16] - numbers[prev][16]) : '';
    set(`${L(col)}18`, { v: weekly, f: `IF(AND(ISNUMBER(${L(col)}16),ISNUMBER(${L(prev)}16)),${L(col)}16-${L(prev)}16,"")`, s: DIET_STYLE.blue });
    const total = hasWeek && numbers[2]?.[16] !== undefined ? dietRound(numbers[col][16] - numbers[2][16]) : '';
    set(`${L(col)}19`, { v: total, f: `IF(AND(ISNUMBER(${L(col)}16),ISNUMBER($B$16)),${L(col)}16-$B$16,"")`, s: DIET_STYLE.blue });
  }

  // Okoliczności tygodnia (zaznaczone w „Samopoczuciu”) i treningi
  set('A20', { v: 'Czy wystąpiła miesiączka, choroba, większy stres, problemy ze spaniem, spotkanie towarzyskie, urlop, podróż służbowa?', s: DIET_STYLE.orange });
  set('B20', { s: DIET_STYLE.orange });
  merges.push('A20:B20');
  for (let k = 1; k <= weekCount; k++) {
    const happened = new Set(events.filter(n => dietInWeek(n.date, weekStart(k))).flatMap(noteEvents));
    if ([...circ, ...wts].some(item => dietInWeek(item.date, weekStart(k)))) happened.delete(NOTE_TAGS.nomeasure);
    set(`${L(2 + k)}20`, { v: [...Object.values(NOTE_TAGS).filter(label => happened.delete(label)), ...happened].join(', '), s: DIET_STYLE.text });
  }

  set('A21', { v: 'ILOŚĆ I RODZAJ TRENINGU W DANYM TYGODNIU', s: DIET_STYLE.orange });
  ['A22', 'A23', 'A24', 'A25'].forEach(ref => set(ref, { s: DIET_STYLE.orange }));
  merges.push('A21:A25');
  const heights = { 1: 22, 2: 22, 3: 30, 4: 30, 20: 62, 26: 30 };
  DIET_TRAININGS.forEach(([type, label], i) => {
    const row = 21 + i;
    set(`B${row}`, { v: label, s: DIET_STYLE.text });
    for (let k = 1; k <= weekCount; k++) {
      if (isWeekWithoutTraining(weekStart(k), trs, summaries)) { // jedno pole na całą kolumnę treningów
        set(`${L(2 + k)}${row}`, { ...(i ? {} : { v: 'bez treningów' }), s: DIET_STYLE.text });
        if (!i) merges.push(`${L(2 + k)}21:${L(2 + k)}${20 + DIET_TRAININGS.length}`);
        continue;
      }
      const { count, minutes, kind } = weekTraining(type, weekStart(k), trs, summaries);
      const text = [kind, [count ? `${count} ×` : '', minutes ? `${minutes} min` : ''].filter(Boolean).join(' / ')].filter(Boolean).join('\n');
      // Excel sam nie podwyższy wiersza, a w kolumnie mieści się około 11 znaków w linii.
      if (kind) heights[row] = Math.max(heights[row] || 0, 15 * (Math.ceil(kind.length / 11) + 1));
      set(`${L(2 + k)}${row}`, { v: minutes || kind ? text : count || '', s: DIET_STYLE.integer });
    }
  });

  // Przypomnienie: wysyłka pomiarów co dwa tygodnie
  for (let k = 2; k <= weekCount; k += 2) set(`${L(2 + k)}26`, { v: 'WYŚLIJ POMIARY', s: DIET_STYLE.red });

  const widths = { 1: 23.66, 2: 26.33 };
  for (let col = 3; col <= lastCol; col++) widths[col] = 14.11;
  return { cells, merges, widths, heights, lastCol };
}

// ---------- Tabela do druku i PDF ----------

function dietitianTableHtml(sheet) {
  const spans = {};
  const covered = new Set();
  const position = ref => {
    const [, letters, row] = ref.match(/^([A-Z]+)(\d+)$/);
    return [[...letters].reduce((n, letter) => n * 26 + letter.charCodeAt(0) - 64, 0), Number(row)];
  };
  sheet.merges.forEach(range => {
    const [[left, top], [right, bottom]] = range.split(':').map(position);
    for (let row = top; row <= bottom; row++) for (let col = left; col <= right; col++) covered.add(`${dietColName(col)}${row}`);
    const corner = range.split(':')[0];
    covered.delete(corner);
    spans[corner] = ` colspan="${right - left + 1}" rowspan="${bottom - top + 1}"`;
  });
  const show = cell => {
    if (typeof cell.v !== 'number') return dietXml(cell.v ?? '');
    if (cell.s === DIET_STYLE.date) return new Date((cell.v - 25569) * 86400000).toLocaleDateString('pl-PL', { timeZone: 'UTC', day: '2-digit', month: '2-digit', year: 'numeric' });
    return formatKg(cell.v);
  };
  let rows = '';
  for (let row = 1; row <= 26; row++) {
    rows += '<tr>';
    for (let col = 1; col <= sheet.lastCol; col++) {
      const ref = `${dietColName(col)}${row}`;
      const cell = sheet.cells[ref];
      if (!covered.has(ref)) rows += `<td${spans[ref] || ''}${cell ? ` class="diet-${cell.s}"` : ''}>${cell ? show(cell) : ''}</td>`;
    }
    rows += '</tr>';
  }
  return `<table>${rows}</table>`;
}

// ---------- Zapis pliku .xlsx ----------

const DIET_CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();
const dietCrc32 = bytes => {
  let c = 0xFFFFFFFF;
  for (let i = 0; i < bytes.length; i++) c = DIET_CRC_TABLE[(c ^ bytes[i]) & 0xFF] ^ (c >>> 8);
  return (c ^ 0xFFFFFFFF) >>> 0;
};

// Zip bez kompresji, z nagłówkami UTF-8.
function dietZip(files) {
  const encoder = new TextEncoder();
  const now = new Date();
  const time = (now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1);
  const date = ((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate();
  const parts = [];
  const central = [];
  let offset = 0;
  files.forEach(({ name, data }) => {
    const nameBytes = encoder.encode(name);
    const crc = dietCrc32(data);
    const local = new DataView(new ArrayBuffer(30));
    local.setUint32(0, 0x04034b50, true);
    local.setUint16(4, 20, true);
    local.setUint16(6, 0x0800, true);
    local.setUint16(10, time, true);
    local.setUint16(12, date, true);
    local.setUint32(14, crc, true);
    local.setUint32(18, data.length, true);
    local.setUint32(22, data.length, true);
    local.setUint16(26, nameBytes.length, true);
    parts.push(new Uint8Array(local.buffer), nameBytes, data);

    const entry = new DataView(new ArrayBuffer(46));
    entry.setUint32(0, 0x02014b50, true);
    entry.setUint16(4, 20, true);
    entry.setUint16(6, 20, true);
    entry.setUint16(8, 0x0800, true);
    entry.setUint16(12, time, true);
    entry.setUint16(14, date, true);
    entry.setUint32(16, crc, true);
    entry.setUint32(20, data.length, true);
    entry.setUint32(24, data.length, true);
    entry.setUint16(28, nameBytes.length, true);
    entry.setUint32(42, offset, true);
    central.push(new Uint8Array(entry.buffer), nameBytes);
    offset += 30 + nameBytes.length + data.length;
  });
  const centralSize = central.reduce((sum, part) => sum + part.length, 0);
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true);
  end.setUint16(8, files.length, true);
  end.setUint16(10, files.length, true);
  end.setUint32(12, centralSize, true);
  end.setUint32(16, offset, true);
  const all = [...parts, ...central, new Uint8Array(end.buffer)];
  const out = new Uint8Array(all.reduce((sum, part) => sum + part.length, 0));
  let pos = 0;
  all.forEach(part => { out.set(part, pos); pos += part.length; });
  return out;
}

const dietXml = text => String(text).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

function dietCellXml(ref, cell) {
  const style = cell.s ? ` s="${cell.s}"` : '';
  if (cell.f !== undefined) {
    if (typeof cell.v === 'number') return `<c r="${ref}"${style}><f>${dietXml(cell.f)}</f><v>${cell.v}</v></c>`;
    return `<c r="${ref}"${style} t="str"><f>${dietXml(cell.f)}</f><v></v></c>`;
  }
  if (typeof cell.v === 'number') return `<c r="${ref}"${style}><v>${cell.v}</v></c>`;
  if (cell.v) return `<c r="${ref}"${style} t="inlineStr"><is><t xml:space="preserve">${dietXml(cell.v)}</t></is></c>`;
  return `<c r="${ref}"${style}/>`;
}

const DIET_STYLES_XML = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
<numFmts count="2"><numFmt numFmtId="164" formatCode="0.0"/><numFmt numFmtId="165" formatCode="dd.mm.yyyy"/></numFmts>
<fonts count="3">
<font><sz val="11"/><name val="Calibri"/></font>
<font><b/><sz val="10"/><name val="Calibri"/></font>
<font><b/><sz val="10"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font>
</fonts>
<fills count="8">
<fill><patternFill patternType="none"/></fill>
<fill><patternFill patternType="gray125"/></fill>
<fill><patternFill patternType="solid"><fgColor rgb="FFD9D9D9"/><bgColor indexed="64"/></patternFill></fill>
<fill><patternFill patternType="solid"><fgColor rgb="FFA9D08E"/><bgColor indexed="64"/></patternFill></fill>
<fill><patternFill patternType="solid"><fgColor rgb="FFFFFF00"/><bgColor indexed="64"/></patternFill></fill>
<fill><patternFill patternType="solid"><fgColor rgb="FFBDD7EE"/><bgColor indexed="64"/></patternFill></fill>
<fill><patternFill patternType="solid"><fgColor rgb="FFF8CBAD"/><bgColor indexed="64"/></patternFill></fill>
<fill><patternFill patternType="solid"><fgColor rgb="FFFF0000"/><bgColor indexed="64"/></patternFill></fill>
</fills>
<borders count="2">
<border><left/><right/><top/><bottom/><diagonal/></border>
<border><left style="thin"><color rgb="FFA6A6A6"/></left><right style="thin"><color rgb="FFA6A6A6"/></right><top style="thin"><color rgb="FFA6A6A6"/></top><bottom style="thin"><color rgb="FFA6A6A6"/></bottom><diagonal/></border>
</borders>
<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
<cellXfs count="13">
<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>
<xf numFmtId="0" fontId="1" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center" wrapText="1"/></xf>
<xf numFmtId="0" fontId="1" fillId="3" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center" wrapText="1"/></xf>
<xf numFmtId="0" fontId="1" fillId="4" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="left" vertical="center" wrapText="1"/></xf>
<xf numFmtId="164" fontId="0" fillId="5" borderId="1" xfId="0" applyNumberFormat="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
<xf numFmtId="165" fontId="0" fillId="5" borderId="1" xfId="0" applyNumberFormat="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
<xf numFmtId="0" fontId="1" fillId="6" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="left" vertical="center" wrapText="1"/></xf>
<xf numFmtId="0" fontId="2" fillId="7" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center" wrapText="1"/></xf>
<xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyBorder="1" applyAlignment="1"><alignment horizontal="left" vertical="center" wrapText="1"/></xf>
<xf numFmtId="1" fontId="0" fillId="5" borderId="1" xfId="0" applyNumberFormat="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
<xf numFmtId="0" fontId="1" fillId="5" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center" wrapText="1"/></xf>
<xf numFmtId="164" fontId="0" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
<xf numFmtId="1" fontId="0" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center" wrapText="1"/></xf>
</cellXfs>
<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>
</styleSheet>`;

// Zwraca bajty pliku .xlsx z jednym arkuszem „Pomiary”.
function buildDietitianXlsx(sheet) {
  const L = dietColName;
  const rows = {};
  Object.entries(sheet.cells).forEach(([ref, cell]) => {
    const [, colText, rowText] = ref.match(/^([A-Z]+)(\d+)$/);
    const col = [...colText].reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0);
    (rows[rowText] ||= []).push({ col, xml: dietCellXml(ref, cell) });
  });
  const rowXml = Object.keys(rows).map(Number).sort((a, b) => a - b).map(row => {
    const height = sheet.heights[row] ? ` ht="${sheet.heights[row]}" customHeight="1"` : '';
    const cells = rows[row].sort((a, b) => a.col - b.col).map(item => item.xml).join('');
    return `<row r="${row}"${height}>${cells}</row>`;
  }).join('');
  const cols = Object.entries(sheet.widths).map(([col, width]) => `<col min="${col}" max="${col}" width="${width}" customWidth="1"/>`).join('');
  const merges = sheet.merges.map(ref => `<mergeCell ref="${ref}"/>`).join('');
  const sheetXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheetPr><pageSetUpPr fitToPage="1"/></sheetPr><dimension ref="A1:${L(sheet.lastCol)}26"/><sheetViews><sheetView workbookViewId="0"/></sheetViews><sheetFormatPr defaultRowHeight="15"/><cols>${cols}</cols><sheetData>${rowXml}</sheetData><mergeCells count="${sheet.merges.length}">${merges}</mergeCells><pageMargins left="0.5" right="0.5" top="0.5" bottom="0.5" header="0.3" footer="0.3"/><pageSetup paperSize="9" orientation="landscape" fitToWidth="1" fitToHeight="1"/></worksheet>`;

  const files = [
    { name: '[Content_Types].xml', text: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>` },
    { name: '_rels/.rels', text: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>` },
    { name: 'xl/workbook.xml', text: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Pomiary" sheetId="1" r:id="rId1"/></sheets><calcPr calcId="191029" fullCalcOnLoad="1"/></workbook>` },
    { name: 'xl/_rels/workbook.xml.rels', text: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>` },
    { name: 'xl/styles.xml', text: DIET_STYLES_XML },
    { name: 'xl/worksheets/sheet1.xml', text: sheetXml }
  ];
  const encoder = new TextEncoder();
  return dietZip(files.map(file => ({ name: file.name, data: encoder.encode(file.text) })));
}
