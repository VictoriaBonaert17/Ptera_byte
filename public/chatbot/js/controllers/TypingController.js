/* CONTRÔLEUR : observe la façon de taper (rien n'est envoyé ni stocké). */
(function (App) {
  'use strict';
  App.TypingController = class {
    constructor(input) {
      this.reset();
      input.addEventListener('input', e => {
        this.inputEvents++;
        const type = e.inputType || '';
        if (type.startsWith('delete')) this.deletions++;
        if (type === 'insertFromPaste' || type === 'insertFromDrop') this.pasted = true;
      });
    }
    reset() { this.inputEvents = 0; this.deletions = 0; this.pasted = false; this.start = Date.now(); }
    snapshot() {
      return { inputEvents: this.inputEvents, deletions: this.deletions, pasted: this.pasted,
               seconds: (Date.now() - this.start) / 1000, hour: new Date().getHours() };
    }
  };
})(globalThis.App = globalThis.App || {});
