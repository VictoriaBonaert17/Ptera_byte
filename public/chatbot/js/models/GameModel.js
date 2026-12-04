/* MODÈLE : état d'une partie (5 à 8 réponses), score, répliques et verdict. */
(function (App) {
  'use strict';
  const MIN = 5, MAX = 8;
  const FALLBACK = {
    low:  ["Hmm. Pour l'instant tu passes pour un être de chair.", "Rien d'accablant. Ça m'agace.", "Je range ma loupe. Pas loin."],
    mid:  ["Intéressant. Je ne sais pas encore quoi en penser, et je déteste ça.", "Noté dans le carnet, page « suspects tièdes ».", "Ni chair ni silicium. Du tofu, pour l'instant."],
    high: ["J'entends d'ici tes ventilateurs.", "Mon détecteur clignote comme un sapin de Noël.", "Continue, tu rédiges très bien mon rapport."]
  };

  App.GameModel = class {
    constructor() { this.reset(); }
    reset() { this.answers = []; this.signals = []; this.memory = {}; this.finished = false; }
    get question() { return App.QuestionBank[this.answers.length]; }
    get score() { return App.AnalyzerModel.score(this.signals); }
    get max() { return MAX; }

    answer(text, meta) {
      const question = this.question;
      const found = App.AnalyzerModel.analyze(question, text, meta, this.memory, this.answers);
      this.signals.push(...found);
      this.answers.push({ question: question.text, text });
      const n = this.answers.length;
      this.finished = n >= MAX || (n >= MIN && (this.score >= 90 || this.score <= 10));
      return this.reaction(question, text, found);
    }

    /* Rebondit sur l'indice le plus fort, sinon cite un mot du suspect. */
    reaction(question, text, found) {
      const best = [...found].sort((a, b) => Math.abs(b.weight) - Math.abs(a.weight))[0];
      if (best) return best.jab;
      if (question.id === 'seed' && this.memory.animal)
        return `« ${this.memory.animal} », hein ? C'est consigné. On en reparlera.`;
      const word = (text.match(/\p{L}{6,}/gu) || []).sort((a, b) => b.length - a.length)[0];
      if (word && this.answers.length % 2) return `« ${word} »… Drôle de mot à glisser sous interrogatoire.`;
      const s = this.score, pool = FALLBACK[s < 40 ? 'low' : s > 60 ? 'high' : 'mid'];
      return pool[this.answers.length % pool.length];
    }

    verdict() {
      const score = this.score;
      const merged = new Map();
      for (const s of this.signals) if (s.weight) merged.set(s.id, s);
      const sorted = [...merged.values()].sort((a, b) => Math.abs(b.weight) - Math.abs(a.weight));
      const forAI = sorted.filter(s => s.weight > 0).slice(0, 4).map(s => s.label);
      const forHuman = sorted.filter(s => s.weight < 0).slice(0, 4).map(s => s.label);
      const type = score >= 65 ? 'ia' : score <= 35 ? 'humain' : 'doute';
      const gap = Math.abs(score - 50);
      return {
        type, score, forAI, forHuman,
        title: { ia: '🤖 Verdict : IA suspectée', humain: '🧍 Verdict : plutôt humain', doute: '🤷 Verdict : affaire non classée' }[type],
        punchline: {
          ia: "Tu peux retirer ta fausse moustache, elle est générée.",
          humain: "Tu es libre. Les indices ont témoigné pour toi.",
          doute: "Soit tu es un humain très appliqué, soit une IA très paresseuse."
        }[type],
        confidence: gap > 35 ? 'assez forte' : gap > 15 ? 'moyenne' : 'faible',
        caveat: "Ce sont des indices, pas des preuves : un humain soigneux ou une IA bien briefée peuvent me tromper."
      };
    }
  };
})(globalThis.App = globalThis.App || {});
