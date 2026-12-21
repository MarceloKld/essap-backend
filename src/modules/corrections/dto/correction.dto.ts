import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import { IsBoolean, IsIn, IsNumber, IsOptional, IsPositive, IsString, IsUUID, Matches, Max, MaxLength, MinLength, ValidateNested } from 'class-validator';
import { PaginationDto } from '../../../common/dto/pagination.dto.js';
import { MOTIFS, type MotifCorrection } from '../calculs-correction.js';

const nettoyer = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);
const majuscules = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim().toUpperCase() : value);
const booleen = ({ value }: { value: unknown }) => (value === 'true' ? true : value === 'false' ? false : value);

/** Seulement ce qui CHANGE : tout le reste est repris du paiement d'origine. */
export class RemplacementDto {
  @ApiPropertyOptional({ example: 'DM260002', description: "Le bon étudiant (erreur d'étudiant)" })
  @IsOptional()
  @Transform(majuscules)
  @Matches(/^[A-Z0-9]{4,30}$/, { message: 'Matricule invalide.' })
  matricule?: string;

  @ApiPropertyOptional({ description: 'Le bon frais (erreur de frais)' })
  @IsOptional()
  @IsUUID()
  fraisId?: string;

  @ApiPropertyOptional({ example: 150, description: 'Le bon montant REÇU (2 décimales au maximum)' })
  @IsOptional()
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 }, { message: 'Le montant doit être un nombre avec 2 décimales au maximum.' })
  @IsPositive({ message: 'Le montant doit être supérieur à zéro.' })
  @Max(99_999_999_999)
  montant?: number;

  @ApiPropertyOptional({ enum: ['USD', 'FC'] })
  @IsOptional()
  @IsIn(['USD', 'FC'])
  devise?: 'USD' | 'FC';

  @ApiPropertyOptional({ enum: ['ESPECES', 'MOBILE_MONEY', 'BANQUE'] })
  @IsOptional()
  @IsIn(['ESPECES', 'MOBILE_MONEY', 'BANQUE'])
  mode?: 'ESPECES' | 'MOBILE_MONEY' | 'BANQUE';

  @ApiPropertyOptional({ description: 'Bordereau ou référence de transaction' })
  @IsOptional()
  @Transform(nettoyer)
  @IsString()
  @MinLength(4)
  @MaxLength(80)
  reference?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  compteBancaireId?: string;
}

export class DemanderCorrectionDto {
  @ApiProperty({ description: 'Le paiement VALIDÉ à corriger' })
  @IsUUID()
  paiementId!: string;

  @ApiProperty({ enum: MOTIFS, description: 'La raison, choisie dans la liste' })
  @IsIn([...MOTIFS])
  motif!: MotifCorrection;

  @ApiProperty({ example: 'Montant saisi par erreur : 100 USD au lieu de 150 USD' })
  @Transform(nettoyer)
  @IsString()
  @MinLength(10, { message: 'Le commentaire doit faire au moins 10 caractères.' })
  @MaxLength(500)
  commentaire!: string;

  @ApiPropertyOptional({ type: RemplacementDto, description: 'Ce qui doit changer. Interdit pour un DOUBLON ; obligatoire pour MONTANT, ETUDIANT, FRAIS et MODE.' })
  @IsOptional()
  @ValidateNested()
  @Type(() => RemplacementDto)
  remplacement?: RemplacementDto;
}

export class DecisionCorrectionDto {
  @ApiPropertyOptional({ example: 'Vérifié avec le reçu papier' })
  @IsOptional()
  @Transform(nettoyer)
  @IsString()
  @MaxLength(500)
  commentaire?: string;
}

export class RefusCorrectionDto {
  @ApiProperty({ example: 'Le reçu papier confirme le montant de 100 USD' })
  @Transform(nettoyer)
  @IsString()
  @MinLength(10, { message: 'Le motif du refus doit faire au moins 10 caractères.' })
  @MaxLength(500)
  motif!: string;
}

/** Pagination et recherche (matricule ou nom de l'étudiant : héritées de q) + filtres. */
export class ListerCorrectionsDto extends PaginationDto {
  @ApiPropertyOptional({ enum: ['EN_ATTENTE_DG', 'EN_ATTENTE_SGAC', 'EXECUTEE', 'REFUSEE', 'RETIREE'] })
  @IsOptional()
  @IsIn(['EN_ATTENTE_DG', 'EN_ATTENTE_SGAC', 'EXECUTEE', 'REFUSEE', 'RETIREE'])
  statut?: 'EN_ATTENTE_DG' | 'EN_ATTENTE_SGAC' | 'EXECUTEE' | 'REFUSEE' | 'RETIREE';

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  paiementId?: string;

  @ApiPropertyOptional({ description: 'true = demandes ouvertes depuis 3 jours ou plus' })
  @IsOptional()
  @Transform(booleen)
  @IsBoolean()
  enRetard?: boolean;
}