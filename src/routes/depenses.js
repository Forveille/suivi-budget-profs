import { ObjectId } from 'mongodb';
import fastifyMultipart from '@fastify/multipart';
import { estAnneeValide } from '../domaine/annees.js';
import { TAILLE_MAX_OCTETS, verifierFichier } from '../domaine/fichiers.js';
import { erreurIntrouvable, erreurValidation } from '../erreurs.js';

const NOM_CHAMP_FICHIER = 'justificatif';
const LONGUEUR_MAX_LIBELLE = 200;
const DATE_ISO = /^(\d{4})-(\d{2})-(\d{2})$/;
const CENTIMES = /^[1-9]\d{0,15}$/;

/** Les champs reçus en multipart sont des chaînes : chaque aide les contrôle et les convertit. */
function libelleRequis(valeur) {
  const libelle = typeof valeur === 'string' ? valeur.trim() : '';
  if (libelle === '' || libelle.length > LONGUEUR_MAX_LIBELLE) {
    throw erreurValidation(`Le champ « libelle » est obligatoire (${LONGUEUR_MAX_LIBELLE} caractères au plus).`, { champ: 'libelle' });
  }
  return libelle;
}

/** Montant en centimes : suite de chiffres uniquement, jamais de décimale, strictement positif. */
function centimesStrictementPositifs(valeur) {
  const montant = typeof valeur === 'string' && CENTIMES.test(valeur) ? Number(valeur) : NaN;
  if (!Number.isSafeInteger(montant)) {
    throw erreurValidation('Le champ « montant » doit être un nombre entier de centimes, strictement positif.', { champ: 'montant' });
  }
  return montant;
}

/** Date de la facture, `AAAA-MM-JJ` et réellement existante. Purement informative. */
function dateIsoRequise(valeur) {
  const correspondance = typeof valeur === 'string' ? DATE_ISO.exec(valeur) : null;
  if (correspondance) {
    const [annee, mois, jour] = correspondance.slice(1).map(Number);
    const date = new Date(Date.UTC(annee, mois - 1, jour));
    if (date.getUTCFullYear() === annee && date.getUTCMonth() === mois - 1 && date.getUTCDate() === jour) return valeur;
  }
  throw erreurValidation('Le champ « date » doit être une date de la forme « 2026-09-14 ».', { champ: 'date' });
}

function anneeRequise(valeur) {
  if (!estAnneeValide(valeur)) {
    throw erreurValidation('Le champ « anneeScolaire » doit avoir la forme « 2026-2027 ».', { champ: 'anneeScolaire' });
  }
  return valeur;
}

/** Vue d'une dépense : le chemin disque du justificatif n'en sort jamais. */
function vueDepense(depense) {
  return {
    _id: depense._id,
    professeurId: depense.professeurId,
    anneeScolaire: depense.anneeScolaire,
    date: depense.date,
    libelle: depense.libelle,
    montant: depense.montant,
    document: depense.document
      ? { nomOrigine: depense.document.nomOrigine, taille: depense.document.taille, typeMime: depense.document.typeMime }
      : null,
  };
}

/**
 * Lit tout le corps multipart en mémoire (10 Mio au plus pour le fichier) avant
 * que quoi que ce soit ne soit écrit : la validation passe donc toujours avant le disque.
 * Les parties sont toutes consommées, même après une erreur, pour ne pas laisser
 * le client en suspens.
 * @returns {Promise<{ champs: Map<string, string>, fichier: null | { tampon: Buffer, nomOrigine: string, typeMime: string } }>}
 */
async function lireCorps(requete) {
  if (!requete.isMultipart()) {
    throw erreurValidation('La requête doit être envoyée en multipart/form-data.', { champ: 'corps' });
  }
  const champs = new Map();
  let fichier = null;
  let refus = null;
  try {
    for await (const partie of requete.parts()) {
      if (partie.type === 'field') {
        champs.set(partie.fieldname, partie.value);
        continue;
      }
      const tampon = await partie.toBuffer();
      if (partie.fieldname !== NOM_CHAMP_FICHIER) {
        refus ??= erreurValidation(`Le fichier doit être envoyé sous le champ « ${NOM_CHAMP_FICHIER} ».`, { champ: NOM_CHAMP_FICHIER });
      } else if (partie.filename && !fichier) {
        fichier = { tampon, nomOrigine: partie.filename, typeMime: partie.mimetype };
      } else if (partie.filename) {
        refus ??= erreurValidation('Un seul justificatif par dépense.', { champ: NOM_CHAMP_FICHIER });
      }
    }
  } catch (erreur) {
    // Le greffon signale le dépassement en 413 : on le rend en 400 lisible.
    if (erreur?.code !== 'FST_REQ_FILE_TOO_LARGE') throw erreur;
    refus ??= erreurValidation(
      `Fichier trop volumineux : la limite est de ${TAILLE_MAX_OCTETS / (1024 * 1024)} Mo.`,
      { champ: 'taille' },
    );
  }
  if (refus) throw refus;
  if (fichier) verifierFichier({ nomOrigine: fichier.nomOrigine, typeMime: fichier.typeMime, taille: fichier.tampon.length });
  return { champs, fichier };
}

/**
 * Routes des dépenses (gestionnaire seul : le contrôle d'accès est fait par le
 * hook d'autorisation). Les montants circulent en centimes entiers.
 */
export async function routesDepenses(api, { obtenirDepots, stockage }) {
  await api.register(fastifyMultipart, {
    defParamCharset: 'utf8',
    limits: { fileSize: TAILLE_MAX_OCTETS, files: 2, fields: 20, parts: 30 },
  });

  async function professeurExistant(valeur) {
    const professeur = typeof valeur === 'string' ? await obtenirDepots().professeurs.parId(valeur) : null;
    if (!professeur) throw erreurValidation('Le professeur indiqué n’existe pas.', { champ: 'professeurId' });
    return professeur._id;
  }

  async function depenseOu404(id) {
    const depense = await obtenirDepots().depenses.parId(id);
    if (!depense) throw erreurIntrouvable('Cette dépense n’existe pas.');
    return depense;
  }

  /** Range le fichier au rebut ; une panne ici ne doit pas masquer l'erreur d'origine. */
  async function rebutSansMasquer(requete, cheminRelatif) {
    try {
      await stockage.mettreAuRebut(cheminRelatif);
    } catch (erreur) {
      requete.log.error({ err: erreur, cheminRelatif }, 'Justificatif à ranger au rebut à la main');
    }
  }

  api.get('/depenses', async (requete) => {
    const { professeurId } = requete.query ?? {};
    let { annee } = requete.query ?? {};
    // Comme GET /api/dotations : sans « annee », l'année courante. Sans paramètre en base, rien à lister.
    if (annee === undefined) {
      annee = (await obtenirDepots().parametres.lire())?.anneeScolaireCourante;
      if (!annee) return [];
    } else if (!estAnneeValide(annee)) {
      throw erreurValidation('Le paramètre « annee » doit avoir la forme « 2026-2027 ».', { champ: 'annee' });
    }
    if (professeurId !== undefined && typeof professeurId !== 'string') {
      throw erreurValidation('Le paramètre « professeurId » est invalide.', { champ: 'professeurId' });
    }
    return (await obtenirDepots().depenses.lister({ annee, professeurId })).map(vueDepense);
  });

  api.post('/depenses', async (requete, reponse) => {
    const { champs, fichier } = await lireCorps(requete);
    const depense = {
      professeurId: await professeurExistant(champs.get('professeurId')),
      anneeScolaire: anneeRequise(champs.get('anneeScolaire')),
      date: dateIsoRequise(champs.get('date')),
      libelle: libelleRequis(champs.get('libelle')),
      montant: centimesStrictementPositifs(champs.get('montant')),
      document: null,
    };

    // Tout est validé : seulement maintenant le fichier touche le disque. Le
    // nom du fichier porte l'identifiant, fixé d'avance pour que la base le reprenne.
    const _id = new ObjectId();
    if (fichier) {
      depense.document = await stockage.enregistrerDocument({ ...fichier, anneeScolaire: depense.anneeScolaire, idDepense: String(_id) });
    }
    try {
      const creee = await obtenirDepots().depenses.creer({ _id, ...depense });
      return reponse.code(201).send(vueDepense(creee));
    } catch (erreur) {
      if (depense.document) await rebutSansMasquer(requete, depense.document.cheminRelatif);
      throw erreur;
    }
  });

  api.put('/depenses/:id', async (requete) => {
    const existante = await depenseOu404(requete.params.id);
    const { champs, fichier } = await lireCorps(requete);

    const modifications = {};
    if (champs.has('professeurId')) modifications.professeurId = await professeurExistant(champs.get('professeurId'));
    if (champs.has('anneeScolaire')) modifications.anneeScolaire = anneeRequise(champs.get('anneeScolaire'));
    if (champs.has('date')) modifications.date = dateIsoRequise(champs.get('date'));
    if (champs.has('libelle')) modifications.libelle = libelleRequis(champs.get('libelle'));
    if (champs.has('montant')) modifications.montant = centimesStrictementPositifs(champs.get('montant'));

    const annee = modifications.anneeScolaire ?? existante.anneeScolaire;
    const ancien = existante.document;
    let nouveau = null;
    let deplace = false;

    // Le disque d'abord, la base ensuite : en cas d'échec de la base, on défait le disque.
    if (fichier) {
      nouveau = await stockage.enregistrerDocument({ ...fichier, anneeScolaire: annee, idDepense: existante._id });
      modifications.document = nouveau;
    } else if (ancien && annee !== existante.anneeScolaire) {
      const cheminRelatif = await stockage.deplacerVersAnnee(ancien.cheminRelatif, annee);
      deplace = true;
      modifications.document = { ...ancien, cheminRelatif };
    }

    let modifiee;
    try {
      modifiee = Object.keys(modifications).length > 0
        ? await obtenirDepots().depenses.modifier(existante._id, modifications)
        : existante;
    } catch (erreur) {
      if (nouveau) {
        await rebutSansMasquer(requete, nouveau.cheminRelatif);
      } else if (deplace) {
        await stockage.deplacerVersAnnee(modifications.document.cheminRelatif, existante.anneeScolaire)
          .catch((echec) => requete.log.error({ err: echec }, 'Justificatif à replacer à la main'));
      }
      throw erreur;
    }
    if (nouveau && ancien) await rebutSansMasquer(requete, ancien.cheminRelatif);
    return vueDepense(modifiee);
  });

  api.delete('/depenses/:id', async (requete, reponse) => {
    const existante = await depenseOu404(requete.params.id);
    // La base d'abord : si le rebut échoue ensuite, le fichier reste en place, rien n'est perdu.
    await obtenirDepots().depenses.supprimer(existante._id);
    if (existante.document) await rebutSansMasquer(requete, existante.document.cheminRelatif);
    return reponse.code(204).send();
  });

  api.get('/depenses/:id/document', async (requete, reponse) => {
    const depense = await depenseOu404(requete.params.id);
    if (!depense.document) throw erreurIntrouvable('Cette dépense n’a pas de justificatif.');
    return stockage.servirDocument(reponse, depense.document);
  });
}
