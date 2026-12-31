import { Injectable, NestMiddleware } from '@nestjs/common';
import type { NextFunction, Request, Response } from 'express';
import { MetriquesService } from './metriques.service.js';

/** Les routes du portail : celles que le mode protection peut limiter ou bloquer. */
const PORTAIL = /^\/api\/v\d+\/(public\/(portail|verification)|etudiant\/(finances|recus))/;

/** Mesure CHAQUE requête, même celles que refuse un garde (429, 503, 401) : c'est ce qui permet de voir la surcharge. */
@Injectable()
export class MesureMiddleware implements NestMiddleware {
  constructor(private readonly metriques: MetriquesService) {}

  use(req: Request, res: Response, next: NextFunction): void {
    const debut = process.hrtime.bigint();
    res.on('finish', () => {
      this.metriques.enregistrer({
        ms: Number(process.hrtime.bigint() - debut) / 1e6,
        statut: res.statusCode,
        portail: PORTAIL.test(req.originalUrl),
      });
    });
    next();
  }
}