import { ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import { IsBoolean, IsIn, IsInt, IsOptional, Matches, Min } from 'class-validator';
import { PaginationDto } from '../../../common/dto/pagination.dto.js';

const majuscules = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim().toUpperCase() : value);

/** Pagination et recherche (libellé : héritées) + filtres. Sans année précisée : l'année ACTIVE. */
export class ListerFraisDto extends PaginationDto {
  @ApiPropertyOptional({ description: "Année scolaire (par défaut : l'année active)" })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  anneeId?: number;

  @ApiPropertyOptional({ enum: ['ACADEMIQUE', 'ANNEXE'] })
  @IsOptional()
  @IsIn(['ACADEMIQUE', 'ANNEXE'])
  nature?: 'ACADEMIQUE' | 'ANNEXE';

  @ApiPropertyOptional({ example: 'MINERVAL' })
  @IsOptional()
  @Transform(majuscules)
  @Matches(/^[A-Z0-9_-]{2,30}$/)
  categorieCode?: string;

  @ApiPropertyOptional({ example: 'L1', description: 'Seulement les frais applicables à cette classe' })
  @IsOptional()
  @Transform(majuscules)
  @Matches(/^[A-Z][A-Z0-9]{0,4}$/)
  classeCode?: string;

  @ApiPropertyOptional({ example: 'AP' })
  @IsOptional()
  @Transform(majuscules)
  @Matches(/^[A-Z0-9-]{2,20}$/)
  filiereCode?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @Transform(({ value }: { value: unknown }) => (value === 'true' ? true : value === 'false' ? false : value))
  @IsBoolean()
  actif?: boolean;
}

export class ApplicablesDto {
  @ApiPropertyOptional({ example: 'L1', description: 'OBLIGATOIRE' })
  @Transform(majuscules)
  @Matches(/^[A-Z][A-Z0-9]{0,4}$/, { message: 'Code de classe invalide.' })
  classeCode!: string;

  @ApiPropertyOptional({ example: 'AP', description: 'Seulement si plusieurs filières ont une classe du même code' })
  @IsOptional()
  @Transform(majuscules)
  @Matches(/^[A-Z0-9-]{2,20}$/)
  filiereCode?: string;

  @ApiPropertyOptional({ description: "Année scolaire (par défaut : l'année active)" })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  anneeId?: number;
}