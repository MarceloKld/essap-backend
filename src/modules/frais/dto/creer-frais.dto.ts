import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize, IsArray, IsIn, IsInt, IsNumber, IsOptional, IsPositive, IsString, Matches, Max, MaxLength, Min, MinLength, ValidateNested,
} from 'class-validator';
import { TrancheDto } from './tranche.dto.js';

const nettoyer = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);
const majuscules = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim().toUpperCase() : value);

export class CreerFraisDto {
  @ApiProperty({ example: 'MINERVAL', description: 'Voir GET /frais/categories' })
  @Transform(majuscules)
  @Matches(/^[A-Z0-9_-]{2,30}$/, { message: 'Code de catégorie invalide.' })
  categorieCode!: string;

  @ApiProperty({ example: 'Minerval L1' })
  @Transform(nettoyer)
  @IsString()
  @MinLength(2)
  @MaxLength(150)
  libelle!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @Transform(nettoyer)
  @IsString()
  @MaxLength(500)
  description?: string;

  @ApiProperty({ example: 300, description: 'Montant total, dans la devise du frais (2 décimales au maximum)' })
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 }, { message: 'Le montant doit être un nombre avec 2 décimales au maximum.' })
  @IsPositive({ message: 'Le montant doit être supérieur à zéro.' })
  @Max(99_999_999_999)
  montantTotal!: number;

  @ApiPropertyOptional({ enum: ['USD', 'FC'], default: 'USD' })
  @IsOptional()
  @IsIn(['USD', 'FC'])
  devise?: 'USD' | 'FC';

  @ApiPropertyOptional({ description: "Année scolaire (par défaut : l'année active)" })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  anneeId?: number;

  @ApiPropertyOptional({ example: 'L1', description: 'Une classe précise. Sans classe ni filière : TOUTES les classes.' })
  @IsOptional()
  @Transform(majuscules)
  @Matches(/^[A-Z][A-Z0-9]{0,4}$/, { message: 'Code de classe invalide.' })
  classeCode?: string;

  @ApiPropertyOptional({ example: 'AP', description: 'Seule : toutes les classes de cette filière. Avec une classe : précise la filière de la classe.' })
  @IsOptional()
  @Transform(majuscules)
  @Matches(/^[A-Z0-9-]{2,20}$/, { message: 'Code de filière invalide.' })
  filiereCode?: string;

  @ApiPropertyOptional({ type: [TrancheDto], description: 'Plan de tranches (facultatif)' })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(24)
  @ValidateNested({ each: true })
  @Type(() => TrancheDto)
  tranches?: TrancheDto[];
}