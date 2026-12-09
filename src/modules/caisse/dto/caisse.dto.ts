import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize, ArrayMinSize, IsArray, IsBoolean, IsIn, IsNumber, IsOptional, IsPositive, IsString, IsUUID, Matches, Max, MaxLength, Min, MinLength, ValidateNested,
} from 'class-validator';
import { PaginationDto } from '../../../common/dto/pagination.dto.js';

const nettoyer = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);
const DATE = /^\d{4}-\d{2}-\d{2}$/;

/** Solde de départ d'une « poche » de la caisse (espèces, mobile money ou UN compte bancaire). Une seule fois par poche. */
export class OuvertureDto {
  @ApiProperty({ enum: ['ESPECES', 'MOBILE_MONEY', 'BANQUE'] })
  @IsIn(['ESPECES', 'MOBILE_MONEY', 'BANQUE'])
  mode!: 'ESPECES' | 'MOBILE_MONEY' | 'BANQUE';

  @ApiProperty({ enum: ['USD', 'FC'] })
  @IsIn(['USD', 'FC'])
  devise!: 'USD' | 'FC';

  @ApiPropertyOptional({ description: 'Obligatoire pour BANQUE (compte dans la même devise), interdit sinon' })
  @IsOptional()
  @IsUUID()
  compteBancaireId?: string;

  @ApiProperty({ example: 500, description: 'Montant de départ, 2 décimales au maximum' })
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 }, { message: 'Le montant doit être un nombre avec 2 décimales au maximum.' })
  @IsPositive({ message: 'Le montant doit être supérieur à zéro.' })
  @Max(99_999_999_999)
  montant!: number;
}

export class AjustementDto extends OuvertureDto {
  @ApiProperty({ enum: ['ENTREE', 'SORTIE'], description: "ENTREE : de l'argent en plus dans la caisse. SORTIE : de l'argent en moins." })
  @IsIn(['ENTREE', 'SORTIE'])
  sens!: 'ENTREE' | 'SORTIE';

  @ApiProperty({ example: "Erreur sur le solde d'ouverture saisi le 01/12" })
  @Transform(nettoyer)
  @IsString()
  @MinLength(10, { message: 'Le motif doit faire au moins 10 caractères.' })
  @MaxLength(150)
  motif!: string;
}

export class LigneComptageDto {
  @ApiProperty({ enum: ['USD', 'FC'] })
  @IsIn(['USD', 'FC'])
  devise!: 'USD' | 'FC';

  @ApiProperty({ example: 247, description: "L'argent réellement compté en espèces (0 si la caisse est vide)" })
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 }, { message: 'Le montant doit être un nombre avec 2 décimales au maximum.' })
  @Min(0, { message: 'Le montant compté ne peut pas être négatif.' })
  @Max(99_999_999_999)
  montantCompte!: number;
}

export class CloturerDto {
  @ApiPropertyOptional({ example: '2026-12-09', description: "Le jour à clôturer (par défaut : aujourd'hui, heure de Kinshasa)" })
  @IsOptional()
  @Matches(DATE, { message: 'Format AAAA-MM-JJ.' })
  jour?: string;

  @ApiProperty({ type: [LigneComptageDto], description: 'Exactement DEUX lignes : USD et FC' })
  @IsArray()
  @ArrayMinSize(2, { message: 'Indiquez le montant compté en USD ET en FC.' })
  @ArrayMaxSize(2, { message: 'Indiquez le montant compté en USD ET en FC.' })
  @ValidateNested({ each: true })
  @Type(() => LigneComptageDto)
  lignes!: LigneComptageDto[];

  @ApiPropertyOptional({ example: 'Billets abîmés mis de côté' })
  @IsOptional()
  @Transform(nettoyer)
  @IsString()
  @MaxLength(500)
  note?: string;
}

export class ListerCloturesDto extends PaginationDto {
  @ApiPropertyOptional({ example: '2026-12-01' })
  @IsOptional()
  @Matches(DATE, { message: 'Format AAAA-MM-JJ.' })
  du?: string;

  @ApiPropertyOptional({ example: '2026-12-31' })
  @IsOptional()
  @Matches(DATE, { message: 'Format AAAA-MM-JJ.' })
  au?: string;

  @ApiPropertyOptional({ description: 'true = seulement les clôtures avec un écart' })
  @IsOptional()
  @Transform(({ value }: { value: unknown }) => (value === 'true' ? true : value === 'false' ? false : value))
  @IsBoolean()
  avecEcart?: boolean;
}