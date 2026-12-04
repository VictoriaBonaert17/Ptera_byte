/* MODÈLE : les huit questions de l'interrogatoire.
   Chaque question a un "piège" (trap) que l'AnalyzerModel sait évaluer. */
(function (App) {
  'use strict';
  App.QuestionBank = [
    { id: 'seed', trap: 'seed',
      text: "Commençons doucement. Cite-moi un animal et une couleur, et dis-moi pourquoi eux. Retiens-les bien, je suis du genre rancunier." },
    { id: 'calc', trap: 'calc',
      text: "Vite, sans calculatrice : 4837 × 291 ?" },
    { id: 'mash', trap: 'mash',
      text: "Pose ta main à plat sur le clavier et tape n'importe quoi. Oui, n'importe quoi. C'est une procédure officielle." },
    { id: 'fake', trap: 'fake',
      text: "Revenons à ton histoire de grand-mère et de tracteur. Tu peux me redonner les détails ?" },
    { id: 'recall', trap: 'recall',
      text: "Sans remonter la conversation (je te vois) : quel animal et quelle couleur m'as-tu donnés au début ?" },
    { id: 'time', trap: 'time',
      text: "Il est quelle heure, à peu près, et tu faisais quoi juste avant de venir te faire interroger ?" },
    { id: 'opinion', trap: 'opinion',
      text: "Pizza à l'ananas. Tranche. Le premier « ça dépend » finit au dossier." },
    { id: 'plea', trap: 'plea',
      text: "Dernière chance. Convaincs-moi que tu es humain, avec un truc qu'une machine n'oserait pas écrire (poliment)." }
  ];
})(globalThis.App = globalThis.App || {});
