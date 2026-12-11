import { ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsIn, IsInt, IsOptional, IsUUID, Matches, Max, Min } from 'class-validator';
import { PaginationDto } from '../../../common/dto/pagination.dto.js';

const DATE = /^\d{4}-\d{2}-\d{2}$/;

export class TableauDeBordDto {
  @ApiPropertyOptional({ default: 30, minimum: 7, maximum: 120, description: 'Fenêtre des échéances à venir, en jours' })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(7)
  @Max(120)
  jours?: number;
}

/** Pagination et recherche dans le libellé (le matricule ou le bénéficiaire y figurent) : héritées de q. */
export class ListerFluxDto extends PaginationDto {
  @ApiPropertyOptional({ enum: ['ENCAISSEMENT', 'ANNULATION_ENCAISSEMENT', 'DEPENSE', 'ANNULATION_DEPENSE', 'OUVERTURE', 'AJUSTEMENT'] })
  @IsOptional()
  @IsIn(['ENCAISSEMENT', 'ANNULATION_ENCAISSEMENT', 'DEPENSE', 'ANNULATION_DEPENSE', 'OUVERTURE', 'AJUSTEMENT'])
  type?: 'ENCAISSEMENT' | 'ANNULATION_ENCAISSEMENT' | 'DEPENSE' | 'ANNULATION_DEPENSE' | 'OUVERTURE' | 'AJUSTEMENT';

  @ApiPropertyOptional({ enum: ['ENTREE', 'SORTIE'] })
  @IsOptional()
  @IsIn(['ENTREE', 'SORTIE'])
  sens?: 'ENTREE' | 'SORTIE';

  @ApiPropertyOptional({ enum: ['ESPECES', 'MOBILE_MONEY', 'BANQUE'] })
  @IsOptional()
  @IsIn(['ESPECES', 'MOBILE_MONEY', 'BANQUE'])
  mode?: 'ESPECES' | 'MOBILE_MONEY' | 'BANQUE';

  @ApiPropertyOptional({ enum: ['USD', 'FC'] })
  @IsOptional()
  @IsIn(['USD', 'FC'])
  devise?: 'USD' | 'FC';

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  compteBancaireId?: string;

  @ApiPropertyOptional({ example: '2026-12-01', description: 'À partir de ce jour (heure de Kinshasa)' })
  @IsOptional()
  @Matches(DATE, { message: 'Format AAAA-MM-JJ.' })
  du?: string;

  @ApiPropertyOptional({ example: '2026-12-31', description: "Jusqu'à ce jour inclus (heure de Kinshasa)" })
  @IsOptional()
  @Matches(DATE, { message: 'Format AAAA-MM-JJ.' })
  au?: string;
}