import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import { IsBoolean, IsIn, IsInt, IsNumber, IsOptional, IsPositive, IsString, IsUUID, Matches, Max, MaxLength, Min, MinLength } from 'class-validator';
import { PaginationDto } from '../../../common/dto/pagination.dto.js';

const nettoyer = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);
const majuscules = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim().toUpperCase() : value);
const DATE = /^\d{4}-\d{2}-\d{2}$/;

export class CreerPaiementDto {
  @ApiProperty({ example: 'DM260001' })
  @Transform(majuscules)
  @Matches(/^[A-Z0-9]{4,30}$/, { message: 'Matricule invalide.' })
  matricule!: string;

  @ApiProperty({ description: 'Identifiant du frais (voir GET /paiements/guichet)' })
  @IsUUID()
  fraisId!: string;

  @ApiProperty({ example: 50, description: 'Montant REÇU, dans la devise du paiement (2 décimales au maximum)' })
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 }, { message: 'Le montant doit être un nombre avec 2 décimales au maximum.' })
  @IsPositive({ message: 'Le montant doit être supérieur à zéro.' })
  @Max(99_999_999_999)
  montant!: number;

  @ApiProperty({ enum: ['USD', 'FC'], description: "Devise de l'argent reçu (peut différer de celle du frais)" })
  @IsIn(['USD', 'FC'])
  devise!: 'USD' | 'FC';

  @ApiProperty({ enum: ['ESPECES', 'MOBILE_MONEY', 'BANQUE'] })
  @IsIn(['ESPECES', 'MOBILE_MONEY', 'BANQUE'])
  mode!: 'ESPECES' | 'MOBILE_MONEY' | 'BANQUE';

  @ApiPropertyOptional({ description: 'Numéro du bordereau (banque) ou de la transaction (mobile money). Interdit en espèces.' })
  @IsOptional()
  @Transform(nettoyer)
  @IsString()
  @MinLength(4)
  @MaxLength(80)
  reference?: string;

  @ApiPropertyOptional({ description: 'Compte bancaire utilisé (obligatoire pour BANQUE, dans la devise du paiement)' })
  @IsOptional()
  @IsUUID()
  compteBancaireId?: string;

  @ApiPropertyOptional({ description: 'Espèces : true par défaut (validé tout de suite). Banque et mobile money : toujours en attente.' })
  @IsOptional()
  @IsBoolean()
  validerImmediatement?: boolean;
}

export class AnnulerPaiementDto {
  @ApiProperty({ example: 'Montant saisi par erreur' })
  @Transform(nettoyer)
  @IsString()
  @MinLength(10, { message: 'Le motif doit faire au moins 10 caractères.' })
  @MaxLength(500)
  motif!: string;
}

export class ListerPaiementsDto extends PaginationDto {
  @ApiPropertyOptional({ enum: ['EN_ATTENTE', 'VALIDE', 'ANNULE'] })
  @IsOptional()
  @IsIn(['EN_ATTENTE', 'VALIDE', 'ANNULE'])
  statut?: 'EN_ATTENTE' | 'VALIDE' | 'ANNULE';

  @ApiPropertyOptional({ enum: ['ESPECES', 'MOBILE_MONEY', 'BANQUE'] })
  @IsOptional()
  @IsIn(['ESPECES', 'MOBILE_MONEY', 'BANQUE'])
  mode?: 'ESPECES' | 'MOBILE_MONEY' | 'BANQUE';

  @ApiPropertyOptional({ enum: ['USD', 'FC'] })
  @IsOptional()
  @IsIn(['USD', 'FC'])
  devise?: 'USD' | 'FC';

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  fraisId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  compteBancaireId?: string;

  @ApiPropertyOptional({ example: '2026-12-01', description: 'À partir de ce jour (heure de Kinshasa)' })
  @IsOptional()
  @Matches(DATE, { message: 'Format AAAA-MM-JJ.' })
  du?: string;

  @ApiPropertyOptional({ example: '2026-12-31', description: "Jusqu'à ce jour inclus (heure de Kinshasa)" })
  @IsOptional()
  @Matches(DATE, { message: 'Format AAAA-MM-JJ.' })
  au?: string;
}

export class JourDto {
  @ApiPropertyOptional({ example: '2026-12-03', description: "Par défaut : aujourd'hui (heure de Kinshasa)" })
  @IsOptional()
  @Matches(DATE, { message: 'Format AAAA-MM-JJ.' })
  date?: string;
}

export class GuichetDto {
  @ApiProperty({ example: 'DM260001' })
  @Transform(majuscules)
  @Matches(/^[A-Z0-9]{4,30}$/, { message: 'Matricule invalide.' })
  matricule!: string;

  @ApiPropertyOptional({ description: "Année scolaire (par défaut : l'année active)" })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  anneeId?: number;
}

export class SituationDto {
  @ApiPropertyOptional({ description: "Année scolaire (par défaut : l'année active)" })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  anneeId?: number;
}