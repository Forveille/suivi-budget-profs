const FORMAT_ANNEE = /^\d{4}$/;

/** Une année civile : quatre chiffres, entre 2000 et 2999. */
export function estAnneeValide(valeur) {
  if (typeof valeur !== 'string' || !FORMAT_ANNEE.test(valeur)) return false;
  const nombre = Number(valeur);
  return nombre >= 2000 && nombre <= 2999;
}

export function anneePour(date) {
  return String(date.getFullYear());
}

export function anneePrecedente(annee) {
  return String(Number(annee) - 1);
}

export function anneeSuivante(annee) {
  return String(Number(annee) + 1);
}
