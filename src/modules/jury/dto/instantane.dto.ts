import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import { IsBoolean, IsIn, IsInt, IsNumber, IsOptional, IsString, Matches, Max, MaxLength, Min, MinLength } from 'class-validator';
import { PaginationDto } from '../../../common/dto/pagination.dto.js';
import { STATUTS_JURY, type StatutJury } from '../calculs-jury.js';

const majuscules = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim().toUpperCase() : value);
const nettoyer = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);
const booleen = ({ value }: { value: unknown }) => (value === 'true' ? true : value === 'false' ? false : value);
const DATE = /^\d{4}-\d{2}-\d{2}$/;

/** Figer la liste d'UNE classe pour UNE année (les deux sont OBLIGATOIRES). */
export class CreerInstantaneDto {
  @ApiProperty({ description: "L'année scolaire (OBLIGATOIRE)" })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  anneeId!: number;

  @ApiProperty({ example: 'L1', description: 'La classe (OBLIGATOIRE)' })
  @Transform(majuscules)
  @Matches(/^[A-Z][A-Z0-9]{0,4}$/, { message: 'Code de classe invalide.' })
  classeCode!: string;

  @ApiPropertyOptional({ example: 'AP' })
  @IsOptional()
  @Transform(majuscules)
  @Matches(/^[A-Z0-9-]{2,20}$/)
  filiereCode?: string;

  @ApiProperty({ example: 'Liste de la veille de la délibération', description: 'Le nom de l’instantané : unique pour cette classe et cette année' })
  @Transform(nettoyer)
  @IsString()
  @MinLength(3, { message: 'Le nom doit faire au moins 3 caractères.' })
  @MaxLength(150)
  libelle!: string;

  @ApiPropertyOptional({ example: '2026-12-16', description: 'Figer la situation à la FIN de ce jour (heure de Kinshasa). Sans date : la situation actuelle.' })
  @IsOptional()
  @Matches(DATE, { message: 'Format AAAA-MM-JJ.' })
  dateReference?: string;
}

export class ListerInstantanesDto extends PaginationDto {
  @ApiPropertyOptional()
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  anneeId?: number;

  @ApiPropertyOptional({ example: 'L1' })
  @IsOptional()
  @Transform(majuscules)
  @Matches(/^[A-Z][A-Z0-9]{0,4}$/)
  classeCode?: string;
}

/** Les mêmes filtres que la liste en direct, appliqués aux données FIGÉES (pagination et recherche : héritées). */
export class FiltresInstantaneDto extends PaginationDto {
  @ApiPropertyOptional({ enum: STATUTS_JURY })
  @IsOptional()
  @IsIn([...STATUTS_JURY])
  statut?: StatutJury;

  @ApiPropertyOptional({ example: 40 })
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  @Max(100)
  pourcentageMin?: number;

  @ApiPropertyOptional({ example: 80 })
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  @Max(100)
  pourcentageMax?: number;

  @ApiPropertyOptional({ enum: ['M', 'F'] })
  @IsOptional()
  @Transform(majuscules)
  @IsIn(['M', 'F'])
  sexe?: 'M' | 'F';

  @ApiPropertyOptional()
  @IsOptional()
  @Transform(booleen)
  @IsBoolean()
  detteAncienne?: boolean;

  @ApiPropertyOptional({ enum: ['nom', 'matricule', 'pourcentage', 'reste'], default: 'nom' })
  @IsOptional()
  @IsIn(['nom', 'matricule', 'pourcentage', 'reste'])
  tri?: 'nom' | 'matricule' | 'pourcentage' | 'reste';
}

export class AffichageInstantaneDto {
  @ApiPropertyOptional({ enum: ['M', 'F'] })
  @IsOptional()
  @Transform(majuscules)
  @IsIn(['M', 'F'])
  sexe?: 'M' | 'F';
}