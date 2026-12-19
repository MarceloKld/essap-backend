/** La liste publique des instituts (GET /public/instituts) : ce qui permet à un visiteur de choisir son établissement. */
const API = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000/api/v1';

export interface InstitutPublic {
  code: string; // ex. « DEMO-LOCAL » : c'est ce code qui désigne l'institut dans toutes les routes publiques
  nom: string;
  sigle: string | null;
  logoUrl: string | null;
  adresse: string | null;
  telephone: string | null;
  telephone2: string | null;
  parDefaut: boolean; // l'institut principal : à pré-sélectionner
}

export interface ListeInstituts {
  instituts: InstitutPublic[];
  codeParDefaut: string | null;
}

export async function lireInstituts(): Promise<ListeInstituts> {
  const reponse = await fetch(`${API}/public/instituts`, { next: { revalidate: 300 } }); // la liste change rarement : 5 minutes
  if (!reponse.ok) throw new Error(`Impossible de charger la liste des instituts (${reponse.status})`);
  return (await reponse.json()) as ListeInstituts;
}