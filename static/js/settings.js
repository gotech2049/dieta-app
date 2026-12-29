// Ustawienia: „Moje dane” i „Na co uważać”. Kopia danych jest w backup.js, folder w files.js, a łączenie z GitHubem w sync.js.
// Profil synchronizuje się tak samo jak w Pomiarach (measurements-data.js), a „Na co uważać” zostaje na tym urządzeniu (health.js).

let app = {
  ...sharedActions,
  profileEdited: false, // „Moje dane” mają niezapisane zmiany

  init() {
    document.getElementById('profile-goal').innerHTML = `<option value="">Nie wybrano</option>${Object.entries(GOALS).map(([goal, label]) => `<option value="${goal}">${capital(label)}</option>`).join('')}`;
    document.getElementById('profile-form').addEventListener('input', () => {
      this.profileEdited = true;
      document.getElementById('profile-saved').textContent = '';
    });
    this.setUpHealth();
    this.loadData();
    this.refresh();
    // Link prosto do sekcji, np. #synchronizacja: otwórz ją, bo pozostałe są zwinięte.
    this.openLinked();
    window.addEventListener('hashchange', () => this.openLinked());
    // Wejście z listy braków w raporcie dla dietetyka.
    document.getElementById('back-to-report').hidden = !sessionStorage.getItem(REPORT_DRAFT_KEY);
    // Zapis w drugiej karcie albo wczytana kopia (backup.js).
    window.addEventListener('storage', () => {
      this.loadData();
      this.refresh();
    });
    window.addEventListener('pageshow', event => { if (event.persisted) this.refresh(); });
  },

  refresh() {
    this.renderProfile();
    renderReminders(); // send-reminder.js
  },

  openLinked() {
    const section = document.getElementById(location.hash.slice(1));
    if (!section?.matches('.settings-section')) return;
    section.open = true;
    section.scrollIntoView();
  },

  // Synchronizacja w tle nie zmienia pól, w których coś właśnie wpisano.
  renderProfile() {
    if (this.profileEdited) return;
    const profile = readProfile();
    const show = (name, value) => { document.getElementById(`profile-${name}`).value = value || ''; };
    document.getElementById('profile-birth').max = dayKey(new Date());
    show('birth', profile?.birthDate);
    show('height', profile?.height);
    show('goal', profile?.goal);
    show('calories', profile?.calories);
    show('start', profile?.startDate);
    document.getElementById('profile-start').max = dayKey(new Date());
    const { first, last } = readReportName();
    show('first', first);
    show('last', last);
    show('email', readDietitianEmail());
  },

  // „Na co uważać” zapisuje się od razu po zaznaczeniu, tylko w tej przeglądarce (health.js).
  setUpHealth() {
    const boxes = (names, chosen) => Object.entries(names).map(([key, label]) => `<label><input type="checkbox" value="${key}" ${chosen?.includes(key) ? 'checked' : ''} />${label}</label>`).join('');
    if ((localStorage.getItem(HEALTH_KEY) || '').includes('"dose"')) saveHealth(readHealth()); // dawne pole „Dawka” znika z pamięci
    const health = readHealth();
    const problems = document.getElementById('health-problems');
    const look = document.getElementById('health-look');
    const name = document.getElementById('health-name');
    problems.innerHTML = boxes(HEALTH_PROBLEMS, health?.watch);
    look.innerHTML = boxes(HEALTH_LOOK, health?.look);
    const injuries = document.getElementById('health-injuries');
    injuries.innerHTML = boxes(Object.fromEntries(Object.entries(INJURIES).map(([key, { label }]) => [key, label])), health?.injuries);
    name.value = health?.name || '';
    // Data przy każdym zaznaczonym miejscu złamania. Pole zostaje, gdy miejsce jest odznaczone, tylko się chowa.
    const places = document.getElementById('health-fractures');
    const dates = document.getElementById('fracture-dates');
    places.innerHTML = boxes(Object.fromEntries(Object.entries(FRACTURES).map(([key, { label }]) => [key, label])), Object.keys(health?.fractures || {}));
    dates.innerHTML = Object.entries(FRACTURES).map(([key, { label }]) => `<div class="input-group" data-place="${key}"><label for="fracture-${key}">${label}: data złamania</label><input id="fracture-${key}" type="date" max="${dayKey(new Date())}" value="${health?.fractures?.[key] || ''}" /></div>`).join('');
    const readFractures = () => Object.fromEntries(checked(places).map(key => [key, document.getElementById(`fracture-${key}`).value]));
    const medInput = group => document.getElementById(`med-${group}-name`);
    const readMeds = () => Object.fromEntries(Object.keys(MEDICINES).map(group => [group, { name: medInput(group).value }]));
    Object.entries(MEDICINES).forEach(([group, list]) => {
      document.getElementById(`med-${group}-list`).innerHTML = Object.keys(list).map(item => `<option value="${item}"></option>`).join('');
      medInput(group).value = health?.meds?.[group]?.name || '';
    });
    const checked = element => [...element.querySelectorAll('input:checked')].map(input => input.value);
    // Każdy zaznaczony problem ma swoją kartę: na co wpływa i kiedy aplikacja ostrzeże. Karta otwiera się raz, zaraz po zaznaczeniu.
    const showChosen = added => {
      const chosen = checked(problems);
      document.getElementById('health-other').hidden = !chosen.includes('other');
      document.getElementById('health-injury').hidden = !chosen.includes('injury');
      Object.keys(MEDICINES).forEach(group => { document.getElementById(`med-${group}`).hidden = !chosen.includes(group); });
      document.getElementById('health-fracture').hidden = !chosen.includes('fracture');
      dates.querySelectorAll('[data-place]').forEach(item => { item.hidden = !checked(places).includes(item.dataset.place); });
      const current = cleanHealth({ watch: chosen, meds: readMeds(), injuries: checked(injuries), fractures: readFractures() }) || {};
      const cards = document.getElementById('health-cards');
      const open = [...cards.querySelectorAll('[open]')].map(card => card.dataset.problem);
      cards.innerHTML = chosen.map(problem => this.healthCard(problem, checked(look), problem === added || open.includes(problem), current)).join('');
    };
    showChosen();
    document.getElementById('health-form').addEventListener('change', event => {
      // Po wpisaniu składnika też otwiera kartę, bo pojawia się w niej nowy opis.
      const medicine = Object.keys(MEDICINES).find(group => event.target === medInput(group) && event.target.value.trim());
      showChosen(medicine || (problems.contains(event.target) && event.target.checked ? event.target.value : ''));
      saveHealth({ watch: checked(problems), meds: readMeds(), injuries: checked(injuries), fractures: readFractures(), name: name.value, look: checked(look) });
      renderReminders();
      document.getElementById('health-saved').textContent = '✓ Zapisano na tym urządzeniu.';
    });
    document.getElementById('health-form').addEventListener('submit', event => event.preventDefault());
  },

  // Przy „Inne” aplikacja pilnuje tylko tego, co wybrano.
  healthCard(problem, look, isOpen, { meds = {}, injuries = [], fractures = {} }) {
    const { source, urgent, ...areas } = HEALTH_INFO[problem];
    const medicine = meds[problem]?.name || '';
    const places = { injury: injuries.map(key => [INJURIES[key].label, INJURIES[key]]), fracture: Object.entries(fractures).map(item => [FRACTURES[item[0]].label, { training: fractureText(item) }]) }[problem];
    const known = places || knownMedicines(problem, medicine);
    const label = places ? known.map(([item]) => item).join(', ') : this.escapeHtml(medicine);
    // Wiersz jest też wtedy, gdy mówi o nim tylko opis składnika.
    const rows = Object.keys(HEALTH_LOOK).filter(area => areas[area] || known.some(([, about]) => about[area])).map(area => {
      const { title = HEALTH_LOOK[area], text, warn } = areas[area] || {};
      const isOn = problem !== 'other' || look.includes(area);
      return { title, isOn, html: `
        <div class="health-area">
          <strong>${title}</strong>
          <div>${!text || (problem === 'other' && isOn) ? '' : `<p>${text}</p>`}${known.filter(([, about]) => about[area]).map(([item, about]) => `<p class="health-own"><strong>${item}:</strong> ${about[area]}</p>`).join('')}${warn && isOn ? `<p class="health-warn">Ostrzeżenie: ${warn}.</p>` : ''}</div>
        </div>` };
    });
    return `
      <details class="health-card" data-problem="${problem}" ${isOpen ? 'open' : ''}>
        <summary><span class="health-name">${HEALTH_PROBLEMS[problem]}${label ? `<small>${label}</small>` : ''}</span>${rows.filter(({ isOn }) => isOn).map(({ title }) => `<span class="health-tag">${title}</span>`).join('')}</summary>
        ${rows.map(({ html }) => html).join('')}
        ${urgent ? `<p class="health-urgent"><strong>Pilna pomoc:</strong> ${urgent}</p>` : ''}
        ${medicine && !known.length ? '<p class="field-hint">Tego składnika nie ma w opisach, więc widzisz tylko ogólne informacje. Zapytaj o niego farmaceutę.</p>' : ''}
        ${source ? `<p class="field-hint">Źródło: ${[source, ...known.map(([, about]) => about.source)].filter(Boolean).join(', ')}.</p>` : ''}
      </details>`;
  },

  saveProfile(event) {
    event.preventDefault();
    const field = name => document.getElementById(`profile-${name}`).value;
    saveProfile(cleanProfile({ ...readProfile(), birthDate: field('birth'), height: field('height'), goal: field('goal'), calories: field('calories'), startDate: field('start') }));
    saveReportName({ first: field('first').trim(), last: field('last').trim() });
    saveDietitianEmail(field('email'));
    this.profileEdited = false;
    this.refresh();
    document.getElementById('profile-saved').textContent = '✓ Zapisano.';
  }
};
