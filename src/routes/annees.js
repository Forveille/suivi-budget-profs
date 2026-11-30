/** Années proposées par les sélecteurs de l'interface (gestionnaire seul). */
export async function routesAnnees(api, { obtenirDepots }) {
  api.get('/annees', async () => {
    const { annees: fiches, dotations, depenses, parametres } = obtenirDepots();
    const anneeCourante = (await parametres.lire())?.anneeCourante ?? null;
    // Années des dotations, des dépenses et des fiches : tout ce qui peut porter un montant.
    const connues = [
      ...await dotations.anneesConnues(),
      ...await depenses.anneesConnues(),
      ...(await fiches.lister()).map((fiche) => fiche._id),
    ];
    const annees = [...new Set(anneeCourante === null ? connues : [...connues, anneeCourante])].sort();
    return { annees, anneeCourante };
  });
}
