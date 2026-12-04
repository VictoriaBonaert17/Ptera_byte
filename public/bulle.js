// Copilote en bulle : s'ouvre et se ferme au clavier (Échap), réponses annoncées aux lecteurs d'écran (role="log").
{
  const bot = $('#bot');
  const fab = $('#bot-open');
  const chatLog = $('#bot-log');
  const input = $('#bot-q');
  const go = $('#bot-go');
  const MODES = {
    ia: (m) => `🤖 IA en ligne (Groq ${esc(m)}, 1 appel)`,
    degrade: () => '⚠️ IA en ligne indisponible : réponse préparée',
    local: () => '📋 Réponse préparée (sans IA en ligne)',
    regle: () => '🛡️ Refus automatique (sans appel IA)',
  };

  const toggle = (open) => {
    bot.hidden = !open;
    fab.setAttribute('aria-expanded', open);
    (open ? input : fab).focus();
  };
  const say = (cls, html) => {
    const m = document.createElement('div');
    m.className = `msg ${cls}`;
    m.innerHTML = html;
    chatLog.append(m);
    chatLog.scrollTop = chatLog.scrollHeight;
    return m;
  };

  async function ask(text) {
    say('me', esc(text));
    input.value = '';
    go.disabled = true;
    const wait = say('ai', '⏳ …');
    try {
      const r = await api('/api/copilot', { question: text, spot_id: $('#spot').value });
      wait.innerHTML = `${esc(r.reponse)}${r.limite ? `<small>⚠️ ${esc(r.limite)}</small>` : ''}
        <small>${MODES[r.mode](r.modele)}${r.certitude ? ` · certitude ${esc(r.certitude)}` : ''}</small>`;
    } catch (err) {
      wait.textContent = `⚠️ ${err.message}`;
    } finally {
      go.disabled = false;
    }
  }

  fab.addEventListener('click', () => toggle(bot.hidden));
  $('#bot-close').addEventListener('click', () => toggle(false));
  bot.addEventListener('keydown', (e) => e.key === 'Escape' && toggle(false));
  $('#bot-form').addEventListener('submit', (e) => {
    e.preventDefault();
    if (input.value.trim()) ask(input.value.trim());
  });
  $('.bot-ex').addEventListener('click', (e) => {
    const b = e.target.closest('[data-q]');
    if (b) ask(b.dataset.q);
  });
}

// Inspecteur Bit (branche chatbot) : même principe de fenêtre ; une seule fenêtre ouverte à la fois pour ne pas se chevaucher
{
  const win = $('#bit');
  const fab = $('#bit-open');
  const frame = win.querySelector('iframe');
  const toggle = (open) => {
    if (open && !$('#bot').hidden) $('#bot-close').click();
    if (open && !frame.src) frame.src = frame.dataset.src; // chargé seulement au premier clic
    win.hidden = !open;
    fab.setAttribute('aria-expanded', open);
    (open ? frame : fab).focus();
  };
  fab.addEventListener('click', () => toggle(win.hidden));
  $('#bit-close').addEventListener('click', () => toggle(false));
  win.addEventListener('keydown', (e) => e.key === 'Escape' && toggle(false));
  // Sans voler le focus, que la bulle copilote vient de placer dans son champ
  $('#bot-open').addEventListener('click', () => { win.hidden = true; fab.setAttribute('aria-expanded', false); });
}
