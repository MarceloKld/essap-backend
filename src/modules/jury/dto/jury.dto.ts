import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import { IsBoolean, IsIn, IsInt, IsNumber, IsOptional, Matches, Max, Min } from 'class-validator';
import { PaginationDto } from '../../../common/dto/pagination.dto.js';
import { STATUTS_JURY, type StatutJury } from '../calculs-jury.js';

const majuscules = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim().toUpperCase() : value);
const booleen = ({ value }: { value: unknown }) => (value === 'true' ? true : value === 'false' ? false : value);
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const CLASSE = /^[A-Z][A-Z0-9]{0,4}$/;

/** Une liste = UNE classe pour UNE année : l'année et la classe sont OBLIGATOIRES. */
export class ListeJuryDto extends PaginationDto {
  @ApiProperty({ description: "L'année scolaire (OBLIGATOIRE)" })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  anneeId!: number;

  @ApiProperty({ example: 'L1', description: 'La classe (OBLIGATOIRE)' })
  @Transform(majuscules)
  @Matches(CLASSE, { message: 'Code de classe invalide.' })
  classeCode!: string;

  @ApiPropertyOptional({ example: 'AP', description: 'Seulement si plusieurs filières ont une classe du même code' })
  @IsOptional()
  @Transform(majuscules)
  @Matches(/^[A-Z0-9-]{2,20}$/)
  filiereCode?: string;

  @ApiPropertyOptional({ enum: STATUTS_JURY, description: 'Les statuts se recoupent : « au moins 50 % » contient aussi les 80 %, 90 % et 100 %' })
  @IsOptional()
  @IsIn([...STATUTS_JURY])
  statut?: StatutJury;

  @ApiPropertyOptional({ example: 40, description: 'Fourchette libre : pourcentage payé minimum' })
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  @Max(100)
  pourcentageMin?: number;

  @ApiPropertyOptional({ example: 80, description: 'Fourchette libre : pourcentage payé maximum' })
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

  @ApiPropertyOptional({ description: 'true = seulement ceux qui ont une dette ancienne ; false = seulement ceux qui n’en ont pas' })
  @IsOptional()
  @Transform(booleen)
  @IsBoolean()
  detteAncienne?: boolean;

  @ApiPropertyOptional({ example: '2026-12-09', description: 'La situation à la FIN de ce jour (heure de Kinshasa) : la liste de la veille de la délibération' })
  @IsOptional()
  @Matches(DATE, { message: 'Format AAAA-MM-JJ.' })
  dateReference?: string;

  @ApiPropertyOptional({ enum: ['nom', 'matricule', 'pourcentage', 'reste'], default: 'nom', description: 'pourcentage : les moins payés d’abord ; reste : les plus endettés d’abord' })
  @IsOptional()
  @IsIn(['nom', 'matricule', 'pourcentage', 'reste'])
  tri?: 'nom' | 'matricule' | 'pourcentage' | 'reste';
}

/** Les statistiques : l'année est obligatoire ; sans classe, toutes les classes de l'année. */
export class StatistiquesJuryDto {
  @ApiProperty({ description: "L'année scolaire (OBLIGATOIRE)" })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  anneeId!: number;

  @ApiPropertyOptional({ example: 'L1' })
  @IsOptional()
  @Transform(majuscules)
  @Matches(CLASSE, { message: 'Code de classe invalide.' })
  classeCode?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @Transform(majuscules)
  @Matches(/^[A-Z0-9-]{2,20}$/)
  filiereCode?: string;

  @ApiPropertyOptional({ enum: ['M', 'F'] })
  @IsOptional()
  @Transform(majuscules)
  @IsIn(['M', 'F'])
  sexe?: 'M' | 'F';

  @ApiPropertyOptional({ example: '2026-12-09' })
  @IsOptional()
  @Matches(DATE, { message: 'Format AAAA-MM-JJ.' })
  dateReference?: string;
}

/** La liste d'affichage : l'année et la classe sont obligatoires. */
export class AffichageJuryDto {
  @ApiProperty({ description: "L'année scolaire (OBLIGATOIRE)" })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  anneeId!: number;

  @ApiProperty({ example: 'L1', description: 'La classe (OBLIGATOIRE)' })
  @Transform(majuscules)
  @Matches(CLASSE, { message: 'Code de classe invalide.' })
  classeCode!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @Transform(majuscules)
  @Matches(/^[A-Z0-9-]{2,20}$/)
  filiereCode?: string;

  @ApiPropertyOptional({ enum: ['M', 'F'] })
  @IsOptional()
  @Transform(majuscules)
  @IsIn(['M', 'F'])
  sexe?: 'M' | 'F';

  @ApiPropertyOptional({ example: '2026-12-09' })
  @IsOptional()
  @Matches(DATE, { message: 'Format AAAA-MM-JJ.' })
  dateReference?: string;
}

export class ParametresJuryDto {
  @ApiProperty({ example: 50, description: 'Seuil « bas » (entier de 1 à 100)' })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  bas!: number;

  @ApiProperty({ example: 80 })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  moyen!: number;

  @ApiProperty({ example: 90 })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  haut!: number;

  @ApiProperty({ example: 100, description: 'Le pourcentage à partir duquel un étudiant est « en ordre »' })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  ordre!: number;
}