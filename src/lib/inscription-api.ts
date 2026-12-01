const API = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000/api/v1';

export type Classe = { code: string; libelle: string };
export type Filiere = { code: string; libelle: string; classes: Classe[] };
export type InfosInscription = {
  ouvert: boolean;
  message: string | null;
  institut: { nom: string; sigle: string | null; logoUrl: string | null; adresse: string | null; telephone: string | null; telephone2: string | null };
  annee: string | null;
  filieres: Filiere[];
};
export type Question = { question: string; jeton: string; validiteSecondes: number };
export type Recu = { reference: string; statut: 'EN_ATTENTE'; message: string };
export type Suivi = { reference: string; statut: 'EN_ATTENTE' | 'FINALISEE' | 'REFUSEE'; creeLe: string; matricule: string | null; message: string };

/** Appelle l'API publique et transforme toute erreur en message lisible (le serveur renvoie { message }). */
async function appeler<T>(chemin: string, options?: { methode?: 'GET' | 'POST'; corps?: unknown }): Promise<T> {
  const reponse = await fetch(`${API}${chemin}`, {
    method: options?.methode ?? 'GET',
    headers: options?.corps ? { 'Content-Type': 'application/json' } : undefined,
    body: options?.corps ? JSON.stringify(options.corps) : undefined,
    cache: 'no-store',
  });
  const donnees = await reponse.json().catch(() => null);
  if (!reponse.ok) {
    const message = donnees?.message;
    throw new Error(Array.isArray(message) ? message.join(' ') : (message ?? `Erreur ${reponse.status}`));
  }
  return donnees as T;
}

export const lireFormulaire = (code: string) => appeler<InfosInscription>(`/public/inscription/${code}`);
export const lireQuestion = (code: string) => appeler<Question>(`/public/inscription/${code}/captcha`);
export const envoyerDemande = (code: string, donnees: Record<string, unknown>) =>
  appeler<Recu>(`/public/inscription/${code}`, { methode: 'POST', corps: donnees });
export const suivreDemande = (code: string, reference: string, dateNaissance: string) =>
  appeler<Suivi>(`/public/inscription/${code}/suivi?reference=${encodeURIComponent(reference)}&dateNaissance=${dateNaissance}`);