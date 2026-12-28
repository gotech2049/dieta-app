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
  },

  // Synchronizacja w tle nie zmienia pól, w których coś właśnie wpisano.
  renderProfile() {
    if (this.profileEdited) return;
    const profile = readProfile();
    const show = (name, value) => { document.getElementById(`profile-${name}`).value = value || ''; };
    document.getElementById('profile-birth').max = dayKey(new Date());
    show('birth', profile?.birthDate);
    show('height', profile?.height);
    show('sex', profile?.sex);
    show('goal', profile?.goal);
  },

  // „Na co uważać” zapisuje się od razu po zaznaczeniu, tylko w tej przeglądarce (health.js).
  setUpHealth() {
    const boxes = (names, chosen) => Object.entries(names).map(([key, label]) => `<label><input type="checkbox" value="${key}" ${chosen?.includes(key) ? 'checked' : ''} />${label}</label>`).join('');
    const health = readHealth();
    const problems = document.getElementById('health-problems');
    const look = document.getElementById('health-look');
    const name = document.getElementById('health-name');
    problems.innerHTML = boxes(HEALTH_PROBLEMS, health?.watch);
    look.innerHTML = boxes(HEALTH_LOOK, health?.look);
    name.value = health?.name || '';
    const checked = element => [...element.querySelectorAll('input:checked')].map(input => input.value);
    // Pole „Inne” i opisy reguł widać dopiero po zaznaczeniu.
    const showChosen = () => {
      const chosen = checked(problems);
      document.getElementById('health-other').hidden = !chosen.includes('other');
      document.querySelectorAll('#health-rules [data-rule]').forEach(rule => { rule.hidden = !chosen.includes(rule.dataset.rule); });
    };
    showChosen();
    document.getElementById('health-form').addEventListener('change', () => {
      showChosen();
      saveHealth({ watch: checked(problems), name: name.value, look: checked(look) });
      renderReminders();
      document.getElementById('health-saved').textContent = '✓ Zapisano na tym urządzeniu.';
    });
    document.getElementById('health-form').addEventListener('submit', event => event.preventDefault());
  },

  saveProfile(event) {
    event.preventDefault();
    const field = name => document.getElementById(`profile-${name}`).value;
    saveProfile(cleanProfile({ ...readProfile(), birthDate: field('birth'), height: field('height'), sex: field('sex'), goal: field('goal') }));
    this.profileEdited = false;
    this.refresh();
    document.getElementById('profile-saved').textContent = '✓ Zapisano.';
  }
};
