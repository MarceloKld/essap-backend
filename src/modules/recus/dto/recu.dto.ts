import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsOptional, IsUUID, Matches } from 'class-validator';
import { PaginationDto } from '../../../common/dto/pagination.dto.js';

const DATE = /^\d{4}-\d{2}-\d{2}$/;

/** Pagination et recherche (numéro, matricule, nom : héritées de q) + filtres. */
export class ListerRecusDto extends PaginationDto {
  @ApiPropertyOptional({ description: "Le reçu d'un paiement précis" })
  @IsOptional()
  @IsUUID()
  paiementId?: string;

  @ApiPropertyOptional({ example: '2026-12-01', description: 'Émis à partir de ce jour (heure de Kinshasa)' })
  @IsOptional()
  @Matches(DATE, { message: 'Format AAAA-MM-JJ.' })
  du?: string;

  @ApiPropertyOptional({ example: '2026-12-31', description: "Émis jusqu'à ce jour inclus (heure de Kinshasa)" })
  @IsOptional()
  @Matches(DATE, { message: 'Format AAAA-MM-JJ.' })
  au?: string;
}

export class RecusDuJourDto {
  @ApiPropertyOptional({ description: "Le reçu d'un paiement précis" })
  @IsOptional()
  @IsUUID()
  paiementId?: string;
}