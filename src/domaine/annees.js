const FORMAT_ANNEE = /^(\d{4})-(\d{4})$/;
const MOIS_RENTREE = 7; // août (janvier = 0)

export function estAnneeValide(valeur) {
  if (typeof valeur !== 'string') return false;
  const correspondance = FORMAT_ANNEE.exec(valeur);
  return correspondance !== null && Number(correspondance[2]) === Number(correspondance[1]) + 1;
}

export function anneeScolairePour(date) {
  const debut = date.getMonth() >= MOIS_RENTREE ? date.getFullYear() : date.getFullYear() - 1;
  return `${debut}-${debut + 1}`;
}

function decaler(annee, decalage) {
  const debut = Number(annee.slice(0, 4)) + decalage;
  return `${debut}-${debut + 1}`;
}

export function anneePrecedente(annee) {
  return decaler(annee, -1);
}

export function anneeSuivante(annee) {
  return decaler(annee, 1);
}
