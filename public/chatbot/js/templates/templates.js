/* TEMPLATES : fonctions qui produisent le HTML. Tout texte est échappé. */
(function (App) {
  'use strict';
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const list = (items, empty) => `<ul>${(items.length ? items : [empty]).map(i => `<li>${esc(i)}</li>`).join('')}</ul>`;

  App.Templates = {
    message: (who, text) => `<div class="msg ${who}"><span class="who">${who === 'bot' ? '🕵️ Inspecteur Bit' : 'Suspect'}</span><p>${esc(text)}</p></div>`,
    verdict: v => `
      <section class="verdict ${v.type}">
        <h2>${esc(v.title)}</h2>
        <p>${esc(v.punchline)}</p>
        <p><strong>Indice « IA » : ${v.score}/100</strong> · confiance ${esc(v.confidence)}</p>
        <h3>Ce qui t'accuse</h3>${list(v.forAI, 'Rien de notable')}
        <h3>Ce qui te défend</h3>${list(v.forHuman, 'Rien de notable')}
        <p class="caveat">${esc(v.caveat)}</p>
      </section>`
  };
})(globalThis.App = globalThis.App || {});
