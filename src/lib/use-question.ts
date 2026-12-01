'use client';

import { useCallback, useEffect, useState } from 'react';
import { lireQuestion, type Question } from '@/lib/inscription-api';

const ATTENTE_MINIMALE_MS = 3000; // le serveur refuse un envoi moins de 2,5 secondes après la question

/**
 * Gère la « petite question » : elle se charge toute seule, se renouvelle quand elle expire ou après une erreur,
 * et le bouton « Envoyer » reste bloqué 3 secondes (prêt = true ensuite).
 */
export function useQuestion(codeInstitut: string) {
  const [question, setQuestion] = useState<Question | null>(null);
  const [pret, setPret] = useState(false);

  const renouveler = useCallback(async () => {
    setPret(false);
    const nouvelle = await lireQuestion(codeInstitut);
    setQuestion(nouvelle);
    setTimeout(() => setPret(true), ATTENTE_MINIMALE_MS);
  }, [codeInstitut]);

  useEffect(() => {
    void renouveler();
    // Une question dure 10 minutes : on la renouvelle un peu avant.
    const minuteur = setInterval(() => void renouveler(), 9 * 60_000);
    return () => clearInterval(minuteur);
  }, [renouveler]);

  return { question, pret, renouveler };
}