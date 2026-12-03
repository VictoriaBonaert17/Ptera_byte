const table = (cols, rows) => `<table><tr>${cols.map((c) => `<th>${c}</th>`).join('')}</tr>${
  rows.map((r) => `<tr>${r.map((v) => `<td>${esc(v)}</td>`).join('')}</tr>`).join('')}</table>`;
const bars = (obj) => {
  const max = Math.max(1, ...Object.values(obj));
  return Object.entries(obj).sort((a, b) => b[1] - a[1]).map(([k, v]) =>
    `<div class="bar"><span>${emoji(k)} ${label(k)}</span><i style="width:${(v / max) * 100}%"></i><b>${v}</b></div>`).join('');
};
const h = (m) => `${Math.floor(m / 60)}h${String(m % 60).padStart(2, '0')}`;
fetch('/api/alerts').then((r) => r.json()).then((list) => {
  document.querySelector('#alerts').innerHTML = list.length ? table(['Niveau', 'Spot', 'Signalements', 'Malades', 'Dernier'],
    list.map((a) => [a.level === 'danger' ? '🚨 Rouge' : '⚠️ Orange', `${a.spot} (${a.city})`,
      Object.entries(a.pollution).map(([k, n]) => `${emoji(k)} ${label(k)} ×${n}`).join(', '), a.health, a.last]))
    : '<p>Aucune alerte en cours 🌊</p>';
});
fetch('/api/stats').then((r) => r.json()).then((s) => {
  document.querySelector('#spots').innerHTML = table(
    ['Ville', 'Spot', 'Sessions', 'Watermen', "Temps d'exposition", 'Avec pollution', 'Avec symptômes'],
    s.bySpot.map((r) => [r.city, r.spot, r.sessions, r.watermen, h(+r.minutes), +r.with_pollution || 0, +r.with_health || 0]));
  document.querySelector('#months').innerHTML = table(['Mois', 'Sessions', "Temps d'exposition"],
    s.byMonth.map((r) => [r.month, r.sessions, h(+r.minutes)]));
  document.querySelector('#pollution').innerHTML = bars(s.pollution);
  document.querySelector('#health').innerHTML = bars(s.health);
  document.querySelector('#products').innerHTML = bars(s.products);
});

/* ---------- Zone admin (le serveur vérifie le rôle à chaque appel : masquer ne sert qu'à l'affichage) ---------- */
const $ = (s) => document.querySelector(s);
async function loadUsers() {
  const r = await fetch('/api/admin/users');
  if (!r.ok) return ($('#users').textContent = 'Accès refusé');
  const users = await r.json();
  $('#users').innerHTML = `<table><tr><th>Pseudo</th><th>Email</th><th>Sessions</th><th>Inscrit le</th><th></th></tr>${
    users.map((u) => `<tr><td>${esc(u.pseudo)}${u.is_admin ? ' 🛠' : ''}</td><td>${esc(u.email)}</td><td>${u.sessions}</td>
      <td>${esc(u.created)}</td><td class="act"><a class="mini-btn" href="/api/admin/users/${u.id}/export">⬇ Données</a>
      ${u.is_admin ? '' : `<button class="mini-btn del" type="button" data-del="${u.id}">🗑 Supprimer</button>`}</td></tr>`).join('')}</table>`;
}
$('#users').addEventListener('click', async (e) => {
  const b = e.target.closest('[data-del]');
  if (!b) return;
  // Confirmation en deux clics (suppression définitive)
  if (!b.dataset.armed) {
    b.dataset.armed = '1';
    b.textContent = '⚠️ Définitif, confirmer ?';
    return;
  }
  b.disabled = true;
  const r = await fetch(`/api/admin/users/${b.dataset.del}`, { method: 'DELETE', headers: { 'Content-Type': 'application/json' }, body: '{}' });
  if (!r.ok) { b.textContent = (await r.json().catch(() => ({}))).error || 'Erreur'; return; }
  loadUsers();
});
fetch('/api/me').then((r) => r.json()).then(({ user }) => {
  if (!user?.isAdmin) return ($('#adminhint').hidden = false);
  $('#exportcsv').hidden = false;
  $('#adminzone').hidden = false;
  loadUsers();
});
