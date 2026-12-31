import { ArgumentsHost, Catch, ExceptionFilter } from '@nestjs/common';
import type { Response } from 'express';
import { PortailIndisponibleException, TropDeRequetesException } from './erreurs-charge.js';

/** Ajoute l'en-tête standard « Retry-After » à toute réponse 429 (trop de requêtes) ou 503 (portail indisponible) du serveur. */
@Catch(TropDeRequetesException, PortailIndisponibleException)
export class FiltreTropDeRequetes implements ExceptionFilter<TropDeRequetesException | PortailIndisponibleException> {
  catch(exception: TropDeRequetesException | PortailIndisponibleException, host: ArgumentsHost): void {
    const reponse = host.switchToHttp().getResponse<Response>();
    reponse.setHeader('Retry-After', String(Math.max(1, Math.ceil(exception.reessayerDansSecondes))));
    reponse.status(exception.getStatus()).json(exception.getResponse());
  }
}