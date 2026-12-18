const $ = (id) => document.getElementById(id);
const url = $('url');

$('address').addEventListener('submit', (event) => {
  event.preventDefault();
  window.spike.navigate(url.value);
});
$('back').addEventListener('click', () => window.spike.back());
$('forward').addEventListener('click', () => window.spike.forward());
$('reload').addEventListener('click', () => window.spike.reload());
$('capture').addEventListener('click', () => window.spike.capture({ tiles: $('tiles').checked }));

window.spike.onState((state) => {
  if (document.activeElement !== url) url.value = state.url;
  $('back').disabled = !state.canGoBack;
  $('forward').disabled = !state.canGoForward;
  $('capture').disabled = state.busy || state.loading || !state.url;
  $('status').textContent = state.loading ? 'Loading…' : state.status;
  $('status').title = state.status;
});
