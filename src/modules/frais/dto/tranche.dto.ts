import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize, IsArray, IsNumber, IsOptional, IsPositive, IsString, Matches, Max, MaxLength, MinLength, ValidateNested,
} from 'class-validator';

const nettoyer = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);
const DATE = /^\d{4}-\d{2}-\d{2}$/;

/** Une ligne du plan : une sous-tranche (ou une tranche sans sous-tranches). */
export class SousTrancheDto {
  @ApiProperty({ example: 'Tranche 1' })
  @Transform(nettoyer)
  @IsString()
  @MinLength(2)
  @MaxLength(100)
  libelle!: string;

  @ApiProperty({ example: 100, description: 'Dans la devise du frais, 2 décimales au maximum' })
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 }, { message: 'Le montant doit être un nombre avec 2 décimales au maximum.' })
  @IsPositive({ message: 'Le montant doit être supérieur à zéro.' })
  @Max(99_999_999_999)
  montant!: number;

  @ApiPropertyOptional({ example: '2026-10-01', description: 'Début de période (facultatif)' })
  @IsOptional()
  @Matches(DATE, { message: 'Le début doit être au format AAAA-MM-JJ.' })
  debutLe?: string;

  @ApiPropertyOptional({ example: '2026-11-30', description: 'Date de fin / échéance (facultatif)' })
  @IsOptional()
  @Matches(DATE, { message: 'La date de fin doit être au format AAAA-MM-JJ.' })
  echeanceLe?: string;
}

/** Une tranche, avec ses sous-tranches facultatives (0 ou au moins 2). */
export class TrancheDto extends SousTrancheDto {
  @ApiPropertyOptional({ type: [SousTrancheDto] })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(12)
  @ValidateNested({ each: true })
  @Type(() => SousTrancheDto)
  sousTranches?: SousTrancheDto[];
}

export class PlanTranchesDto {
  @ApiProperty({ type: [TrancheDto], description: 'Liste VIDE = supprimer le plan (le frais se paie alors en une fois)' })
  @IsArray()
  @ArrayMaxSize(24)
  @ValidateNested({ each: true })
  @Type(() => TrancheDto)
  tranches!: TrancheDto[];
}