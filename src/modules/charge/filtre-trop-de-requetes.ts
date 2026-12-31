import { ArgumentsHost, Catch, ExceptionFilter } from '@nestjs/common';
import type { Response } from 'express';
import { TropDeRequetesException } from './erreurs-charge.js';

/** Ajoute l'en-tête standard « Retry-After » à toute réponse 429 du serveur. */
@Catch(TropDeRequetesException)
export class FiltreTropDeRequetes implements ExceptionFilter<TropDeRequetesException> {
  catch(exception: TropDeRequetesException, host: ArgumentsHost): void {
    const reponse = host.switchToHttp().getResponse<Response>();
    reponse.setHeader('Retry-After', String(Math.max(1, Math.ceil(exception.reessayerDansSecondes))));
    reponse.status(429).json(exception.getResponse());
  }
}