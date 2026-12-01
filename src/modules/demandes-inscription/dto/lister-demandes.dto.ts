import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsIn, IsOptional } from 'class-validator';
import { PaginationDto } from '../../../common/dto/pagination.dto.js';

export const STATUTS_DEMANDE = ['EN_ATTENTE', 'FINALISEE', 'REFUSEE'] as const;

/** Pagination et recherche (nom, prénom, téléphone, référence : héritées) + filtre par statut. */
export class ListerDemandesDto extends PaginationDto {
  @ApiPropertyOptional({ enum: STATUTS_DEMANDE })
  @IsOptional()
  @IsIn(STATUTS_DEMANDE)
  statut?: (typeof STATUTS_DEMANDE)[number];
}