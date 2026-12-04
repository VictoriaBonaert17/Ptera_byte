/* Point d'entrée : assemble Modèle, Vue et Contrôleurs. */
document.addEventListener('DOMContentLoaded', () => {
  const view = new App.ChatView();
  const typing = new App.TypingController(view.input);
  new App.GameController(new App.GameModel(), view, typing);
});
