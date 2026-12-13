import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import { IsBoolean, IsIn, IsInt, IsNumber, IsOptional, Matches, Min } from 'class-validator';
import { PaginationDto } from '../../../common/dto/pagination.dto.js';

const majuscules = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim().toUpperCase() : value);

/** Pagination et recherche (matricule ou nom : héritées de q) + filtres. Sans année : TOUTES les années (dette cumulée). */
export class ListerDettesDto extends PaginationDto {
  @ApiPropertyOptional({ description: 'Une seule année scolaire (par défaut : toutes)' })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  anneeId?: number;

  @ApiPropertyOptional({ example: 'L1', description: "La classe de l'étudiant dans l'année considérée" })
  @IsOptional()
  @Transform(majuscules)
  @Matches(/^[A-Z][A-Z0-9]{0,4}$/, { message: 'Code de classe invalide.' })
  classeCode?: string;

  @ApiPropertyOptional({ example: 100, description: 'Dette minimale, en équivalent USD' })
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  minimum?: number;

  @ApiPropertyOptional({ description: 'true = seulement ceux qui ont une part en retard ; false = seulement ceux qui n’en ont pas' })
  @IsOptional()
  @Transform(({ value }: { value: unknown }) => (value === 'true' ? true : value === 'false' ? false : value))
  @IsBoolean()
  enRetard?: boolean;

  @ApiPropertyOptional({ enum: ['reste', 'retard', 'nom'], default: 'reste' })
  @IsOptional()
  @IsIn(['reste', 'retard', 'nom'])
  tri?: 'reste' | 'retard' | 'nom';
}

export class GuichetDettesDto {
  @ApiProperty({ example: 'DM250902' })
  @Transform(majuscules)
  @Matches(/^[A-Z0-9]{4,30}$/, { message: 'Matricule invalide.' })
  matricule!: string;
}