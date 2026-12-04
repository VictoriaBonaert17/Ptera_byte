/* VUE : seul fichier (avec les templates) qui modifie la page. */
(function (App) {
  'use strict';
  const $ = id => document.getElementById(id);

  App.ChatView = class {
    constructor() {
      this.log = $('log'); this.form = $('form'); this.input = $('input'); this.send = $('send');
      this.intro = $('intro'); this.game = $('game'); this.progress = $('progress'); this.gauge = $('gauge');
      this.startBtn = $('start'); this.quitBtn = $('quit'); this.replayBtn = $('replay'); this.copyBtn = $('copy');
      this.after = $('after');
    }
    showGame() {
      this.intro.hidden = true; this.game.hidden = false; this.after.hidden = true;
      this.form.hidden = false; this.quitBtn.hidden = false; this.log.innerHTML = '';
      this.copyBtn.textContent = 'Copier la conversation';
    }
    showIntro() { this.game.hidden = true; this.intro.hidden = false; }
    addMessage(who, text) { this.append(App.Templates.message(who, text)); }
    showVerdict(v) { this.append(App.Templates.verdict(v)); this.form.hidden = true; this.quitBtn.hidden = true; this.after.hidden = false; }
    append(html) { this.log.insertAdjacentHTML('beforeend', html); this.log.scrollTop = this.log.scrollHeight; }
    setStatus(n, max, score) { this.progress.textContent = `Réponses : ${n} / ${max}`; this.gauge.value = score; }
    setBusy(busy) { this.input.disabled = this.send.disabled = busy; if (!busy) this.input.focus(); }
    takeInput() { const v = this.input.value.trim(); if (v) this.input.value = ''; return v; }
  };
})(globalThis.App = globalThis.App || {});
