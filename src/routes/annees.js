/** Années proposées par les sélecteurs de l'interface (gestionnaire seul). */
export async function routesAnnees(api, { obtenirDepots }) {
  api.get('/annees', async () => {
    const { dotations, depenses, parametres } = obtenirDepots();
    const anneeCourante = (await parametres.lire())?.anneeScolaireCourante ?? null;
    // Mêmes années que `calculerSoldes` (dotations et dépenses) : le professeur et le gestionnaire voient les mêmes.
    const connues = [...new Set([...await dotations.anneesConnues(), ...await depenses.anneesConnues()])];
    const annees = [...new Set(anneeCourante === null ? connues : [...connues, anneeCourante])].sort();
    return { annees, anneeCourante };
  });
}
