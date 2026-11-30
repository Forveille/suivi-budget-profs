import { ObjectId } from 'mongodb';

/**
 * Convertit une chaîne en ObjectId, ou rend null si elle est mal formée.
 * @param {string} id
 * @returns {ObjectId | null}
 */
export function versObjectId(id) {
  return typeof id === 'string' && /^[0-9a-f]{24}$/i.test(id) ? new ObjectId(id) : null;
}

/**
 * Rend le document avec `_id` converti en chaîne (null reste null).
 * @param {object | null} document
 * @returns {object | null}
 */
export function versObjetSimple(document) {
  return document ? { ...document, _id: String(document._id) } : null;
}

/**
 * Lit un document par identifiant chaîne ; null si l'identifiant est mal formé ou inconnu.
 * @param {import('mongodb').Collection} collection
 * @param {string} id
 */
export async function lireParId(collection, id) {
  const _id = versObjectId(id);
  return _id ? versObjetSimple(await collection.findOne({ _id })) : null;
}

/**
 * Modifie (`$set`) un document par identifiant chaîne et rend le document à jour, ou null.
 * @param {import('mongodb').Collection} collection
 * @param {string} id
 * @param {object} champs
 */
export async function modifierParId(collection, id, champs) {
  const _id = versObjectId(id);
  if (!_id) return null;
  const maj = await collection.findOneAndUpdate({ _id }, { $set: champs }, { returnDocument: 'after' });
  return versObjetSimple(maj);
}

/**
 * Insère un document et rend sa version simple avec `_id` en chaîne.
 * @param {import('mongodb').Collection} collection
 * @param {object} document
 */
export async function inserer(collection, document) {
  const { insertedId } = await collection.insertOne({ ...document });
  return versObjetSimple({ ...document, _id: insertedId });
}

/**
 * Modifie un document trouvé par `filtre` en journalisant, dans `modifications`, chaque champ
 * réellement changé (avec son motif). Rend le document à jour (`_id` en chaîne), ou null s'il n'existe pas.
 * @param {import('mongodb').Collection} collection
 * @param {object} filtre
 * @param {object} champs
 * @param {string} motif
 * @param {Date} maintenant
 */
export async function modifierAvecJournal(collection, filtre, champs, motif, maintenant) {
  const actuel = await collection.findOne(filtre);
  if (!actuel) return null;
  const entrees = Object.entries(champs)
    .filter(([champ, valeur]) => (actuel[champ] ?? null) !== valeur)
    .map(([champ, nouvelleValeur]) => ({ date: maintenant, champ, ancienneValeur: actuel[champ] ?? null, nouvelleValeur, motif }));
  if (entrees.length > 0) {
    await collection.updateOne({ _id: actuel._id }, { $set: champs, $push: { modifications: { $each: entrees } } });
  }
  return versObjetSimple(await collection.findOne({ _id: actuel._id }));
}
