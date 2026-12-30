// Moduł potrzebuje szerokości telefonu, więc w węższej kolumnie jest pomniejszony, żeby zmieściły się wszystkie.
const MODULE_WIDTH = 385; // telefon i pasek przewijania
function fitModules() {
  const width = document.querySelector('.columns').scrollWidth / document.querySelectorAll('iframe').length;
  document.querySelectorAll('iframe').forEach(frame => { frame.style.zoom = Math.min(1, width / MODULE_WIDTH); });
}
window.addEventListener('resize', fitModules);
fitModules();

// Wszystkie moduły obok siebie. Link z jednego modułu do drugiego (np. „uzupełnij”) otwiera się w kolumnie tamtego modułu.
// Prośbę przysyła sync.js z ramki. Przyjmuje tylko od własnych ramek i tylko adresy modułów, które tu są.
window.addEventListener('message', ({ source, data }) => {
  const frames = [...document.querySelectorAll('iframe')];
  const [, name, hash] = /^app-([a-z]+)\.html(#[\w-]*)?$/.exec(data?.openModule) || [];
  const target = frames.find(frame => frame.id === name);
  if (!target || !frames.some(frame => frame.contentWindow === source)) return;
  if (hash) {
    // Bez wczytywania od nowa, żeby nie zniknęło nic, co jest tam właśnie wpisane.
    const { history, location } = target.contentWindow;
    history.replaceState(null, '', location.pathname); // drugi klik w ten sam link też ma zadziałać
    location.hash = hash;
  }
  target.scrollIntoView({ inline: 'nearest' });
});
