import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import { IsBoolean, IsIn, IsInt, IsNumber, IsOptional, IsPositive, IsString, IsUUID, Matches, Max, MaxLength, Min, MinLength } from 'class-validator';
import { PaginationDto } from '../../../common/dto/pagination.dto.js';

const nettoyer = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);
const DATE = /^\d{4}-\d{2}-\d{2}$/;

export class CreerDepenseDto {
  @ApiProperty({ example: 3, description: 'Voir GET /depenses/categories' })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  categorieId!: number;

  @ApiProperty({ example: 'Ramettes de papier A4', description: "L'objet de la dépense" })
  @Transform(nettoyer)
  @IsString()
  @MinLength(2)
  @MaxLength(200)
  libelle!: string;

  @ApiProperty({ example: 'Papeterie Centrale' })
  @Transform(nettoyer)
  @IsString()
  @MinLength(2)
  @MaxLength(150)
  beneficiaire!: string;

  @ApiProperty({ example: 120, description: '2 décimales au maximum' })
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 }, { message: 'Le montant doit être un nombre avec 2 décimales au maximum.' })
  @IsPositive({ message: 'Le montant doit être supérieur à zéro.' })
  @Max(99_999_999_999)
  montant!: number;

  @ApiProperty({ enum: ['USD', 'FC'] })
  @IsIn(['USD', 'FC'])
  devise!: 'USD' | 'FC';

  @ApiProperty({ enum: ['ESPECES', 'MOBILE_MONEY', 'BANQUE'] })
  @IsIn(['ESPECES', 'MOBILE_MONEY', 'BANQUE'])
  mode!: 'ESPECES' | 'MOBILE_MONEY' | 'BANQUE';

  @ApiPropertyOptional({ description: 'Obligatoire pour BANQUE (compte dans la même devise), interdit sinon' })
  @IsOptional()
  @IsUUID()
  compteBancaireId?: string;

  @ApiPropertyOptional({ description: 'N° de facture ou de pièce ; obligatoire pour MOBILE_MONEY (n° de transaction)' })
  @IsOptional()
  @Transform(nettoyer)
  @IsString()
  @MinLength(4)
  @MaxLength(80)
  reference?: string;

  @ApiPropertyOptional({ example: '2026-12-05', description: "Date de la dépense (par défaut : aujourd'hui, jamais dans le futur)" })
  @IsOptional()
  @Matches(DATE, { message: 'Format AAAA-MM-JJ.' })
  dateDepense?: string;
}

/** Motif d'un refus ou d'une annulation. */
export class MotifDepenseDto {
  @ApiProperty({ example: 'Pièce justificative illisible' })
  @Transform(nettoyer)
  @IsString()
  @MinLength(10, { message: 'Le motif doit faire au moins 10 caractères.' })
  @MaxLength(500)
  motif!: string;
}

export class ListerDepensesDto extends PaginationDto {
  @ApiPropertyOptional({ enum: ['EN_ATTENTE', 'VALIDEE', 'REFUSEE', 'ANNULEE'] })
  @IsOptional()
  @IsIn(['EN_ATTENTE', 'VALIDEE', 'REFUSEE', 'ANNULEE'])
  statut?: 'EN_ATTENTE' | 'VALIDEE' | 'REFUSEE' | 'ANNULEE';

  @ApiPropertyOptional()
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  categorieId?: number;

  @ApiPropertyOptional({ enum: ['ESPECES', 'MOBILE_MONEY', 'BANQUE'] })
  @IsOptional()
  @IsIn(['ESPECES', 'MOBILE_MONEY', 'BANQUE'])
  mode?: 'ESPECES' | 'MOBILE_MONEY' | 'BANQUE';

  @ApiPropertyOptional({ enum: ['USD', 'FC'] })
  @IsOptional()
  @IsIn(['USD', 'FC'])
  devise?: 'USD' | 'FC';

  @ApiPropertyOptional({ example: '2026-12-01', description: 'Dépenses datées à partir de ce jour' })
  @IsOptional()
  @Matches(DATE, { message: 'Format AAAA-MM-JJ.' })
  du?: string;

  @ApiPropertyOptional({ example: '2026-12-31', description: "Dépenses datées jusqu'à ce jour inclus" })
  @IsOptional()
  @Matches(DATE, { message: 'Format AAAA-MM-JJ.' })
  au?: string;
}

export class CreerCategorieDepenseDto {
  @ApiProperty({ example: 'Bibliothèque' })
  @Transform(nettoyer)
  @IsString()
  @MinLength(2)
  @MaxLength(100)
  libelle!: string;
}

export class ModifierCategorieDepenseDto {
  @ApiPropertyOptional()
  @IsOptional()
  @Transform(nettoyer)
  @IsString()
  @MinLength(2)
  @MaxLength(100)
  libelle?: string;

  @ApiPropertyOptional({ description: 'false = désactiver (les anciennes dépenses gardent leur catégorie)' })
  @IsOptional()
  @IsBoolean()
  actif?: boolean;
}