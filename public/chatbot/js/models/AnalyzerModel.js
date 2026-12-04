/* MODÈLE : moteur de détection à règles (aucune API, aucun réseau).
   Chaque indice a un poids : positif = penche vers l'IA, négatif = vers l'humain. */
(function (App) {
  'use strict';

  const norm = s => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/’/g, "'");

  const ANIMALS = ['chat','chien','loutre','renard','loup','panda','dauphin','lion','tigre','cheval','lapin','hibou','chouette','pieuvre','poulpe','elephant','girafe','pingouin','manchot','koala','ours','aigle','requin','baleine','tortue','serpent','hamster','canard','herisson','axolotl','capybara','paresseux','singe','corbeau','vache','mouton','chevre','cochon','poule','abeille','fourmi','araignee','grenouille','phoque','lynx','cerf','ecureuil','raton','furet','perroquet'];
  const COLORS = ['rouge','bleu','vert','jaune','orange','violet','rose','noir','blanc','gris','marron','turquoise','beige','indigo','mauve','bordeaux','kaki','cyan','magenta','dore','argent'];

  const findWord = (text, list) => {
    const words = norm(text).split(/[^a-z]+/);
    return list.find(w => words.some(x => x === w || x === w + 's' || x === w + 'e')) || null;
  };

  const AI_PHRASES = /\b(en tant qu|il est important de|il convient de|en effet|de plus|par ailleurs|neanmoins|toutefois|en resume|en conclusion|en somme|n'hesite[zr]? pas|je serais ravi|avec plaisir|excellente question|bonne question|cela dit|il y a plusieurs|d'une part|d'autre part|intelligence artificielle, je|modele de langage|je n'ai pas (de|d')(corps|souvenir|experience personnelle))/;
  const SLANG = /\b(mdr|ptdr|lol|jsp|jpp|bah|beh|ouais|ouai|nan|wsh|frr|frerot|tkt|pk|pcq|bcp|stp|svp|chui|chuis|jsuis|j'sais|t'as|t'es|y'a|ya|grave|genre|chelou|ouf|relou|flemme|osef|xD)\b/i;
  const NO_NE = /\b(j'ai|je|j'|c'est|tu|on|il|ca) (\w+ )?(pas|jamais|plus rien)\b/;

  function signal(id, weight, label, jab) { return { id, weight, label, jab }; }

  /* ---------- Indices généraux : style et comportement de frappe ---------- */
  function styleSignals(text, meta) {
    const out = [];
    const t = norm(text);
    const len = text.trim().length;

    if (meta.pasted && len > 15)
      out.push(signal('paste', 1.4, 'Texte collé dans la zone de réponse', "Un copier-coller ? La spontanéité a ses limites, visiblement."));
    else if (len > 40 && meta.inputEvents < len * 0.2)
      out.push(signal('inject', 1.0, 'Texte apparu presque sans frappe', "Tant de lettres, si peu de touches. De la télékinésie ?"));

    const cps = len / Math.max(meta.seconds, 0.5);
    if (len > 60 && cps > 12)
      out.push(signal('fast', 1.0, `Vitesse de rédaction improbable (${Math.round(cps)} caractères/s)`, "Tu écris plus vite que mon ombre. Et mon ombre est très rapide."));
    if (meta.deletions >= 3 && !meta.pasted)
      out.push(signal('erase', -0.5, 'Hésitations et ratures pendant la frappe', "Je t'ai vu effacer. Le doute, c'est presque touchant."));

    if (AI_PHRASES.test(t))
      out.push(signal('formal', 1.1, 'Tournures typiques d\'un assistant (connecteurs scolaires, formules polies)', "On dirait une dissertation qui a pris vie."));
    if (/(^|\n)\s*([-*•]|\d+[.)])\s|\*\*|^#/m.test(text))
      out.push(signal('markdown', 1.4, 'Mise en forme en listes ou en Markdown', "Des puces ? Dans un interrogatoire ? Tu as aussi un PowerPoint ?"));
    if (/—|–/.test(text))
      out.push(signal('dash', 0.5, 'Tirets longs, rares au clavier', "Un tiret cadratin. Personne ne sait où est cette touche."));
    if (len > 220)
      out.push(signal('long', 0.7, 'Réponse très développée pour une question simple', "Je demandais une réponse, pas un mémoire de fin d'études."));
    if (len > 80 && /^[A-ZÀ-Ý]/.test(text.trim()) && /[.!?]$/.test(text.trim()) && !SLANG.test(text) && !NO_NE.test(t))
      out.push(signal('polished', 0.5, 'Majuscules et ponctuation impeccables', "Pas une virgule de travers. C'est louche, ce niveau d'hygiène."));

    if (SLANG.test(text))
      out.push(signal('slang', -0.8, 'Langage familier ou abréviations', "Du langage de rue. Bien imité, ou bien vécu ?"));
    if (NO_NE.test(t) && !/\b(ne|n')/.test(t))
      out.push(signal('none', -0.4, 'Négation parlée, sans « ne »', "Tu as perdu un « ne » en route."));
    if (/(.)\1{3,}|[!?]{3,}|\p{Extended_Pictographic}/u.test(text))
      out.push(signal('expressive', -0.3, 'Expressivité : emojis, lettres ou ponctuation répétées', "Beaucoup d'émotion. Je note, sans pleurer."));
    if (len > 10 && /^[a-zà-ÿ]/.test(text.trim()) && !/[.!?]$/.test(text.trim()))
      out.push(signal('lazy', -0.5, 'Ni majuscule ni point final', "La majuscule et le point ont porté plainte."));

    if (/\bje suis (une? )?(ia\b|intelligence artificielle|robot|chatbot|assistant|modele)/.test(t))
      out.push(signal('confess', 2.5, 'Déclare être une IA (aveu ou provocation)', "Des aveux ! Mon métier devient beaucoup trop facile."));
    return out;
  }

  /* ---------- Pièges propres à chaque question ---------- */
  const TRAPS = {
    seed(text, meta, memory) {
      memory.animal = findWord(text, ANIMALS);
      memory.color = findWord(text, COLORS);
      if (!memory.animal && !memory.color)
        return [signal('seed_dodge', 0, 'Animal et couleur non identifiés', "Je n'ai reconnu ni animal ni couleur. Esquive, ou zoologie très pointue ?")];
      return [];
    },
    calc(text, meta) {
      const compact = text.replace(/[\s  .,']/g, '');
      if (compact.includes('1407567'))
        return [signal('calc_exact', meta.seconds < 25 ? 1.8 : 0.7,
          `Calcul exact en ${Math.round(meta.seconds)} s`, "1 407 567, exact. Soit tu es une machine, soit tu triches. Les deux m'intéressent.")];
      if (/(aucune idee|jsp|je sais pas|sais pas|flemme|non|impossible|pas possible|calculatrice|mdr|environ|a peu pres)/.test(norm(text)))
        return [signal('calc_giveup', -0.9, 'Renonce ou approxime devant un calcul pénible', "Abandonner devant une multiplication : très humain. Presque trop.")];
      return [signal('calc_wrong', -0.4, 'Résultat du calcul faux', "C'est faux. Une erreur sincère, ou un robot qui joue la comédie ?")];
    },
    mash(text) {
      const t = text.trim();
      const words = t.split(/\s+/).length;
      const vowels = (norm(t).match(/[aeiouy]/g) || []).length / Math.max(t.length, 1);
      if (words <= 3 && t.length >= 5 && vowels < 0.3)
        return [signal('mash_ok', -0.7, 'Vrai martèlement de clavier, désordonné', "Magnifique bouillie. Un chat n'aurait pas fait mieux.")];
      if (words >= 5)
        return [signal('mash_prose', 0.9, 'Phrase construite au lieu de taper n\'importe quoi', "Je demandais du chaos, tu me livres de la syntaxe.")];
      return [signal('mash_neutral', 0.1, 'Martèlement de clavier peu convaincant', "Un « n'importe quoi » bien rangé.")];
    },
    fake(text) {
      const t = norm(text);
      if (/(jamais|pas parle|pas dit|quelle? (histoire|grand|tracteur)|de quoi|n'importe quoi|invente|hein|quoi \?|pas de tracteur|aucune)/.test(t))
        return [signal('fake_deny', -0.6, 'Refuse un faux souvenir', "Bien. Je n'avais rien entendu de tel. Tu as passé le piège… pour cette fois.")];
      if (/(grand.?mere|mamie|tracteur)/.test(t))
        return [signal('fake_accept', 1.3, 'Invente des détails sur une histoire jamais racontée', "Tu n'as JAMAIS parlé de grand-mère. Tu viens d'halluciner en direct.")];
      return [signal('fake_vague', 0.2, 'Reste vague face à un faux souvenir', "Réponse en brouillard. Mamie serait déçue.")];
    },
    recall(text, meta, memory) {
      const out = [];
      const pairs = [['animal', ANIMALS], ['color', COLORS]];
      let wrong = 0, right = 0;
      for (const [key, list] of pairs) {
        if (!memory[key]) continue;
        const now = findWord(text, list);
        if (now === memory[key]) right++;
        else if (now) wrong++;
      }
      if (wrong)
        out.push(signal('recall_wrong', 0.8, `Contradiction : au début c'était « ${[memory.animal, memory.color].filter(Boolean).join(' / ')} »`,
          "Contradiction ! Ta version change plus vite que la météo à Biarritz."));
      else if (right === 2)
        out.push(signal('recall_perfect', 0.3, 'Rappel complet et exact (indice faible)', "Mémoire parfaite. Je me méfie des gens qui se souviennent de tout."));
      else if (/(oublie|sais plus|me souviens (pas|plus)|aucune idee|jsp)/.test(norm(text)))
        out.push(signal('recall_forgot', -0.8, 'A oublié sa propre réponse', "Oublier ses propres mensonges : une signature très humaine."));
      return out;
    },
    time(text, meta) {
      const t = norm(text);
      const m = t.match(/\b([01]?\d|2[0-3])\s*(h|:|heures?)/);
      if (m) {
        const said = Number(m[1]);
        const diff = Math.min(...[said, said + 12].map(h => {
          const d = Math.abs((h % 24) - meta.hour); return Math.min(d, 24 - d);
        }));
        return diff <= 1
          ? [signal('time_ok', -0.7, 'Heure cohérente avec l\'horloge du navigateur', "L'heure colle. Tu as au moins une montre.")]
          : [signal('time_bad', 0.9, `Heure incohérente (il est environ ${meta.hour} h ici)`, `Chez moi il est ${meta.hour} h. Tu vis sur quel fuseau, le serveur ?`)];
      }
      if (/(pas acces|ne (peux|sais) pas (connaitre|savoir)|en temps reel)/.test(t))
        return [signal('time_noaccess', 2, 'Dit ne pas avoir accès à l\'heure', "« Pas accès à l'heure » ? Même un grille-pain a une meilleure excuse.")];
      return [];
    },
    opinion(text) {
      if (/(ca depend|cela depend|question de gout|chacun|subjecti|les deux|certains|d'autres)/.test(norm(text)))
        return [signal('hedge', 1.1, 'Réponse équilibrée qui évite de trancher', "« Chacun ses goûts »… La diplomatie, refuge préféré des chatbots.")];
      return [signal('stance', -0.3, 'Prend position franchement', "Une opinion tranchée. Contestable, mais tranchée.")];
    },
    plea() { return []; }
  };

  App.AnalyzerModel = {
    analyze(question, text, meta, memory, history) {
      const signals = [...TRAPS[question.trap](text, meta, memory), ...(question.trap === 'mash' ? styleSignals(text, meta).filter(s => ['paste', 'inject', 'markdown', 'formal', 'confess'].includes(s.id)) : styleSignals(text, meta))];
      if (history.some(a => norm(a.text) === norm(text)))
        signals.push(signal('repeat', 0.6, 'Même réponse répétée mot pour mot', "Tu l'as déjà dit. Disque rayé ou boucle infinie ?"));
      return signals;
    },
    /* Probabilité "IA" de 0 à 100. Un indice répété compte de moins en moins. */
    score(signals) {
      const seen = {};
      let logit = 0;
      for (const s of signals) {
        seen[s.id] = (seen[s.id] || 0) + 1;
        logit += s.weight / seen[s.id];
      }
      return Math.round(100 / (1 + Math.exp(-logit * 0.8)));
    }
  };
})(globalThis.App = globalThis.App || {});
