/** Années proposées par les sélecteurs de l'interface (gestionnaire seul). */
export async function routesAnnees(api, { obtenirDepots }) {
  api.get('/annees', async () => {
    const { dotations, parametres } = obtenirDepots();
    const anneeCourante = (await parametres.lire())?.anneeScolaireCourante ?? null;
    const connues = await dotations.anneesConnues();
    const annees = [...new Set(anneeCourante === null ? connues : [...connues, anneeCourante])].sort();
    return { annees, anneeCourante };
  });
}
