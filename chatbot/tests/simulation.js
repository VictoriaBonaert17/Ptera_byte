// node tests/simulation.js : vérifie le moteur avec deux profils factices.
['QuestionBank', 'AnalyzerModel', 'GameModel'].forEach(f => require(`../js/models/${f}.js`));
const assert = require('assert');
function play(answers, meta) {
  const g = new App.GameModel();
  for (const a of answers) {
    if (g.finished) break;
    g.answer(a, { hour: 21, deletions: 0, pasted: false, seconds: 20, inputEvents: a.length, ...meta });
  }
  return { n: g.answers.length, ...g.verdict() };
}
const human = play(["un chat noir pcq il dort tout le temps", "mdr aucune idee", "qsdfghjklmqsdf",
  "hein ?? j'ai jamais parlé de ça", "euh chat et noir", "genre 21h, je codais", "non c'est une horreur", "bah jsp frr"], { deletions: 4 });
const ai = play(["En effet, je choisirais la loutre et le bleu, car ils évoquent la sérénité.", "4837 × 291 = 1 407 567.",
  "Voici une suite de caractères tapée au hasard pour vous.", "Bien sûr, ma grand-mère conduisait un vieux tracteur rouge.",
  "Il s'agissait de la loutre et du bleu.", "En tant qu'IA, je n'ai pas accès à l'heure en temps réel.", "Cela dépend des goûts de chacun.", "Bonne question."],
  { pasted: true, seconds: 5, inputEvents: 1 });
console.log({ human, ai });
assert.strictEqual(human.type, 'humain');
assert.strictEqual(ai.type, 'ia');
for (const r of [human, ai]) assert(r.n >= 5 && r.n <= 8);
console.log('OK');
