import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import { IsBoolean, IsIn, IsOptional, IsString, Matches, MaxLength, MinLength } from 'class-validator';
import { PaginationDto } from '../../../common/dto/pagination.dto.js';

const nettoyer = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);
const majuscules = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim().toUpperCase() : value);
const SWIFT = /^[A-Z]{4}[A-Z]{2}[A-Z0-9]{2}([A-Z0-9]{3})?$/;

export class CreerCompteDto {
  @ApiProperty({ example: 'Rawbank' })
  @Transform(nettoyer)
  @IsString()
  @MinLength(2)
  @MaxLength(100)
  banque!: string;

  @ApiProperty({ example: 'ESSAP - Compte en dollars', description: 'Titulaire du compte' })
  @Transform(nettoyer)
  @IsString()
  @MinLength(2)
  @MaxLength(150)
  intitule!: string;

  @ApiProperty({ example: '05100-51001-00012345678-90' })
  @Transform(nettoyer)
  @Matches(/^[A-Za-z0-9][A-Za-z0-9 .\-/]{3,39}$/, { message: 'Numéro de compte invalide (4 à 40 caractères : lettres, chiffres, espace, point, tiret, barre).' })
  numeroCompte!: string;

  @ApiProperty({ enum: ['USD', 'FC'] })
  @IsIn(['USD', 'FC'])
  devise!: 'USD' | 'FC';

  @ApiPropertyOptional({ example: 'Gombe' })
  @IsOptional()
  @Transform(nettoyer)
  @IsString()
  @MaxLength(100)
  agence?: string;

  @ApiPropertyOptional({ example: 'RAWBCDKX', description: 'Code SWIFT / BIC (8 ou 11 caractères)' })
  @IsOptional()
  @Transform(majuscules)
  @Matches(SWIFT, { message: 'Code SWIFT invalide (8 ou 11 caractères).' })
  swift?: string;

  @ApiPropertyOptional({ description: 'true = ce compte pourra être affiché aux étudiants (portail, reçus)' })
  @IsOptional()
  @IsBoolean()
  visibleEtudiants?: boolean;
}

/** La banque, le numéro et la devise ne changent JAMAIS : on désactive le compte et on en crée un autre. */
export class ModifierCompteDto {
  @ApiPropertyOptional()
  @IsOptional()
  @Transform(nettoyer)
  @IsString()
  @MinLength(2)
  @MaxLength(150)
  intitule?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @Transform(nettoyer)
  @IsString()
  @MaxLength(100)
  agence?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @Transform(majuscules)
  @Matches(SWIFT, { message: 'Code SWIFT invalide (8 ou 11 caractères).' })
  swift?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  visibleEtudiants?: boolean;

  @ApiPropertyOptional({ description: 'false = désactiver (l’historique des paiements est conservé)' })
  @IsOptional()
  @IsBoolean()
  actif?: boolean;
}

export class ListerComptesDto extends PaginationDto {
  @ApiPropertyOptional({ enum: ['USD', 'FC'] })
  @IsOptional()
  @IsIn(['USD', 'FC'])
  devise?: 'USD' | 'FC';

  @ApiPropertyOptional()
  @IsOptional()
  @Transform(({ value }: { value: unknown }) => (value === 'true' ? true : value === 'false' ? false : value))
  @IsBoolean()
  actif?: boolean;
}