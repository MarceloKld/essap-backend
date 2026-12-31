import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { APP_GUARD } from '@nestjs/core';
import { ThrottlerModule } from '@nestjs/throttler';
import { GardeDebit } from './modules/charge/garde-debit.js';
import { ChargeModule } from './modules/charge/charge.module.js';
import { LoggerModule } from 'nestjs-pino';
import { schemaEnv } from './config/validation-env.js';
import { PrismaModule } from './prisma/prisma.module.js';
import { AuditModule } from './modules/audit/audit.module.js';
import { AuthModule } from './modules/auth/auth.module.js';
import { JwtAuthGuard } from './modules/auth/guards/jwt-auth.guard.js';
import { RolesGuard } from './modules/auth/guards/roles.guard.js';
import { EtudiantsModule } from './modules/etudiants/etudiants.module.js';
import { InstitutsModule } from './modules/instituts/instituts.module.js';
import { SanteModule } from './modules/sante/sante.module.js';
import { ScolariteModule } from './modules/scolarite/scolarite.module.js';
import { StructureModule } from './modules/structure/structure.module.js';
import { FraisModule } from './modules/frais/frais.module.js';
import { TauxChangeModule } from './modules/taux-change/taux-change.module.js';
import { ComptesBancairesModule } from './modules/comptes-bancaires/comptes-bancaires.module.js';
import { PaiementsModule } from './modules/paiements/paiements.module.js';
import { DepensesModule } from './modules/depenses/depenses.module.js';
import { CaisseModule } from './modules/caisse/caisse.module.js';
import { RapportsModule } from './modules/rapports/rapports.module.js';
import { TresorerieModule } from './modules/tresorerie/tresorerie.module.js';
import { ParcoursModule } from './modules/parcours/parcours.module.js';
import { JuryModule } from './modules/jury/jury.module.js';
import { PublicInstitutsModule } from './modules/public-instituts/public-instituts.module.js';
import { CorrectionsModule } from './modules/corrections/corrections.module.js';
import { AuditIntegriteModule } from './modules/audit-integrite/audit-integrite.module.js';
import { PortailModule } from './modules/portail/portail.module.js';
import { DemandesInscriptionModule } from './modules/demandes-inscription/demandes-inscription.module.js';
import { EspaceEtudiantModule } from './modules/espace-etudiant/espace-etudiant.module.js';
import { UtilisateursModule } from './modules/utilisateurs/utilisateurs.module.js';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true, validationSchema: schemaEnv }),

    LoggerModule.forRoot({
      pinoHttp: {
        level: process.env.NODE_ENV === 'production' ? 'info' : 'debug',
        transport:
          process.env.NODE_ENV !== 'production'
            ? { target: 'pino-pretty', options: { singleLine: true } }
            : undefined,
        redact: ['req.headers.authorization', 'req.headers.cookie', 'res.headers["set-cookie"]'],
      },
    }),

    ThrottlerModule.forRoot([{ name: 'defaut', ttl: 60_000, limit: 100 }]),

    PrismaModule,
    AuditModule,
    AuthModule,
    InstitutsModule,
    UtilisateursModule,
    ScolariteModule,
    StructureModule,
    FraisModule,
    TauxChangeModule,
    ComptesBancairesModule,
    PaiementsModule,
    DepensesModule,
    CaisseModule,
    RapportsModule,
    TresorerieModule,
    ParcoursModule,
    JuryModule,
    PublicInstitutsModule,
    CorrectionsModule,
    AuditIntegriteModule,
    PortailModule,
    ChargeModule,
    DemandesInscriptionModule,
    EspaceEtudiantModule,
    EtudiantsModule,
    SanteModule,
  ],
  providers: [
    // L'ORDRE COMPTE : 1) débit  2) qui es-tu ?  3) as-tu le droit ?
    { provide: APP_GUARD, useClass: GardeDebit },
    { provide: APP_GUARD, useClass: JwtAuthGuard },
    { provide: APP_GUARD, useClass: RolesGuard },
  ],
})
export class AppModule {}