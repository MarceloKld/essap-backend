import { HttpException, HttpStatus } from '@nestjs/common';

export const MESSAGE_TROP_DE_REQUETES = 'Trop de requêtes. Réessayez dans quelques instants.';
export const MESSAGE_PORTAIL_INDISPONIBLE = 'Le portail est momentanément indisponible. Réessayez dans quelques minutes.';

/** « Trop de requêtes » : le même message et le même format pour TOUTES les limites du serveur (adresse, matricule, file d'attente). */
export class TropDeRequetesException extends HttpException {
  constructor(readonly reessayerDansSecondes: number) {
    super({ statusCode: 429, error: 'Too Many Requests', message: MESSAGE_TROP_DE_REQUETES, reessayerDansSecondes }, HttpStatus.TOO_MANY_REQUESTS);
  }
}

/** Le mode protection est au niveau « BLOQUÉ » : le portail public ne répond plus, les services prioritaires fonctionnent. */
export class PortailIndisponibleException extends HttpException {
  constructor(readonly reessayerDansSecondes: number) {
    super(
      { statusCode: 503, error: 'Service Unavailable', code: 'PORTAIL_INDISPONIBLE', message: MESSAGE_PORTAIL_INDISPONIBLE, reessayerDansSecondes },
      HttpStatus.SERVICE_UNAVAILABLE,
    );
  }
}