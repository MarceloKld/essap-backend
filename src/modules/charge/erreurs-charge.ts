import { HttpException, HttpStatus } from '@nestjs/common';

export const MESSAGE_TROP_DE_REQUETES = 'Trop de requêtes. Réessayez dans quelques instants.';

/** « Trop de requêtes » : le même message et le même format pour TOUTES les limites du serveur (adresse, matricule, file d'attente). */
export class TropDeRequetesException extends HttpException {
  constructor(readonly reessayerDansSecondes: number) {
    super({ statusCode: 429, error: 'Too Many Requests', message: MESSAGE_TROP_DE_REQUETES, reessayerDansSecondes }, HttpStatus.TOO_MANY_REQUESTS);
  }
}