// Libellés et emojis affichés pour les codes stockés en base
const LABELS = {
  creme_solaire: 'Crème solaire', parfum_deodorant: 'Parfum / Déo', creme_hydratante: 'Crème hydratante',
  maquillage: 'Maquillage', essence: 'Essence', cigarette: 'Cigarette', engrais_pesticides: 'Engrais / pesticides',
  peintures: 'Peintures', autre: 'Autre',
  dechets: 'Déchets', mousse: 'Mousse', odeur: 'Odeur', eau_trouble: 'Eau trouble', hydrocarbures: 'Hydro­carbures', /* ­ : tiret seulement si le mot doit être coupé */
  algues: 'Algues', rejet_egout: "Rejet d'égout",
  otite: 'Otite', gastro: 'Gastro', irritation_peau: 'Irritation peau', conjonctivite: 'Conjonctivite',
};
const EMOJI = {
  creme_solaire: '🧴', parfum_deodorant: '🌸', creme_hydratante: '💧', maquillage: '💄', essence: '⛽', cigarette: '🚬',
  engrais_pesticides: '🌾', peintures: '🎨', autre: '❓',
  dechets: '🗑️', mousse: '🫧', odeur: '👃', eau_trouble: '🟤', hydrocarbures: '🛢️', algues: '🌿', rejet_egout: '🚽',
  otite: '👂', gastro: '🤢', irritation_peau: '🔴', conjonctivite: '👁️',
};
const label = (k) => LABELS[k] || k;
const emoji = (k) => EMOJI[k] || '•';
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
