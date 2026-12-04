// Chiffres réels du classifieur (la page ne les écrit pas en dur)
fetch('/api/check/status').then((r) => r.json()).then((s) => {
  document.getElementById('ex').textContent = s.local.exemples;
  document.getElementById('prec').textContent = s.local.precision;
}).catch(() => {});
