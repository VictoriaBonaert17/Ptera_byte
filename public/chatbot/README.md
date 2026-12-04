# Inspecteur Bit – défi « To IA or not to BE »

## Lancer
Ouvrir `index.html` dans un navigateur. Aucun serveur, aucune API, aucune dépendance.

## Architecture MVC
- Modèles : `js/models/` (questions, analyse, état de la partie et verdict)
- Vue et templates : `js/views/`, `js/templates/`, `index.html`
- Contrôleurs : `js/controllers/` (déroulement, observation de la frappe)

## Stratégie de détection
Moteur maison à règles pondérées, écrit en JavaScript (pas de modèle d'apprentissage).
1. Comportement : collage, texte apparu sans frappe, vitesse, ratures.
2. Style : connecteurs scolaires, listes, ponctuation ; à l'inverse familiarités et négligences.
3. Pièges : calcul pénible, martèlement de clavier, faux souvenir, rappel d'une réponse, heure, opinion tranchée.

Les poids sont additionnés puis convertis en indice de 0 à 100 (≥ 65 : IA, ≤ 35 : humain, sinon doute).
La partie s'arrête après 5 réponses si l'indice est ≥ 90 ou ≤ 10, sinon au plus tard à 8.

## Limites
- L'indice n'est pas une probabilité calibrée : les poids sont choisis à la main.
- Un humain qui recopie à la main une réponse d'IA échappe aux indices de collage.
- Une IA à qui l'on demande d'écrire « comme un humain » peut tromper le moteur.
- La compréhension repose sur des mots-clés : ironie et formulations inattendues sont mal comprises.
- La dictée vocale, le clavier mobile ou des outils d'accessibilité peuvent fausser les indices de frappe.
- Les questions sont fixes : on peut s'y préparer.

## Livrables restants
- [ ] URL du projet en ligne + chemin vers le chatbot
- [ ] Conversation test avec réponses humaines + verdict (bouton « Copier la conversation »)
- [ ] Conversation test avec réponses d'une IA + verdict
- [ ] Vidéo de 2 minutes maximum
