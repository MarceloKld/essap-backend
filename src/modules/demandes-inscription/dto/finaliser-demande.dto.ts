import { ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  ArrayUnique, IsArray, IsBoolean, IsIn, IsInt, IsOptional, IsString, IsUUID, Matches, MaxLength, Min, ValidateNested,
} from 'class-validator';
import { ModifierEtudiantDto } from '../../etudiants/dto/modifier-etudiant.dto.js';
import { DECISIONS } from '../../etudiants/dto/inscrire-etudiant.dto.js';
import { PIECES_DOSSIER } from '../../etudiants/pieces.js';

const majuscules = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim().toUpperCase() : value);

/** Ce que le SGAC renseigne au guichet pour FINALISER une demande. Tout est facultatif pour une première inscription. */
export class FinaliserDemandeDto {
  @ApiPropertyOptional({ enum: PIECES_DOSSIER, isArray: true, description: 'Pièces remises au guichet' })
  @IsOptional()
  @IsArray()
  @ArrayUnique()
  @IsIn(PIECES_DOSSIER, { each: true })
  piecesFournies?: string[];

  @ApiPropertyOptional({ example: 'Kinshasa' })
  @IsOptional()
  @Transform(({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @MaxLength(100)
  faitA?: string;

  @ApiPropertyOptional({ description: 'Corriger la classe demandée' })
  @IsOptional()
  @Transform(majuscules)
  @Matches(/^[A-Z][A-Z0-9]{0,4}$/)
  classeCode?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @Transform(majuscules)
  @Matches(/^[A-Z0-9-]{2,20}$/)
  filiereCode?: string;

  @ApiPropertyOptional({ description: "Année scolaire (par défaut : l'année active)" })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  anneeId?: number;

  @ApiPropertyOptional({ description: 'Créer malgré un doublon détecté (autre personne de même identité)' })
  @IsOptional()
  @IsBoolean()
  ignorerDoublon?: boolean;

  @ApiPropertyOptional({ type: ModifierEtudiantDto, description: "Corrections apportées aux informations saisies par le candidat" })
  @IsOptional()
  @ValidateNested()
  @Type(() => ModifierEtudiantDto)
  corrections?: ModifierEtudiantDto;

  // ---- Réinscription seulement : à quel étudiant existant rattacher la demande, et quelle décision
  @ApiPropertyOptional({ description: 'Réinscription : identifiant de l’étudiant existant' })
  @IsOptional()
  @IsUUID()
  etudiantId?: string;

  @ApiPropertyOptional({ enum: DECISIONS, description: 'Réinscription : PASSAGE, REDOUBLEMENT ou REPRISE' })
  @IsOptional()
  @IsIn(DECISIONS)
  decision?: 'PASSAGE' | 'REDOUBLEMENT' | 'REPRISE';
}