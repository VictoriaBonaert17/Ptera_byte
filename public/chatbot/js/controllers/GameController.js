/* CONTRÔLEUR : relie les actions du visiteur au modèle et à la vue. */
(function (App) {
  'use strict';
  App.GameController = class {
    constructor(model, view, typing) {
      Object.assign(this, { model, view, typing, timers: [], transcript: [] });
      view.startBtn.addEventListener('click', () => this.start());
      view.replayBtn.addEventListener('click', () => this.start());
      view.quitBtn.addEventListener('click', () => this.quit());
      view.copyBtn.addEventListener('click', () => this.copy());
      view.form.addEventListener('submit', e => { e.preventDefault(); this.submit(); });
      view.input.addEventListener('keydown', e => {
        if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); this.submit(); }
      });
    }
    later(fn, ms) { this.timers.push(setTimeout(fn, ms)); }
    stopTimers() { this.timers.forEach(clearTimeout); this.timers = []; }
    say(who, text) { this.transcript.push(`${who === 'bot' ? 'Inspecteur' : 'Suspect'} : ${text}`); this.view.addMessage(who, text); }

    start() {
      this.stopTimers(); this.model.reset(); this.transcript = [];
      this.view.showGame(); this.view.input.value = '';
      this.view.setStatus(0, this.model.max, 50);
      this.say('bot', "Assieds-toi. J'ai des raisons de croire que tu es une IA. Prouve-moi le contraire.");
      this.ask();
    }
    ask() {
      this.say('bot', this.model.question.text);
      this.view.setBusy(false);
      this.typing.reset();
    }
    submit() {
      if (this.model.finished || this.view.input.disabled) return;
      const meta = this.typing.snapshot();
      const text = this.view.takeInput();
      if (!text) return;
      this.view.setBusy(true);
      this.say('user', text);
      const reaction = this.model.answer(text, meta);
      this.view.setStatus(this.model.answers.length, this.model.max, this.model.score);
      this.later(() => {
        this.say('bot', reaction);
        this.later(() => this.model.finished ? this.conclude() : this.ask(), 700);
      }, 600);
    }
    conclude() {
      const v = this.model.verdict();
      this.transcript.push('', v.title, `Indice IA : ${v.score}/100 (confiance ${v.confidence})`,
        `Accusation : ${v.forAI.join(' ; ') || 'rien'}`, `Défense : ${v.forHuman.join(' ; ') || 'rien'}`, v.caveat);
      this.view.showVerdict(v);
    }
    quit() { this.stopTimers(); this.view.showIntro(); }
    async copy() {
      try { await navigator.clipboard.writeText(this.transcript.join('\n')); this.view.copyBtn.textContent = 'Copié ✔'; }
      catch (e) { window.prompt('Copie la conversation :', this.transcript.join('\n')); }
    }
  };
})(globalThis.App = globalThis.App || {});
