import { ENTRY_TYPES, type EntryType } from '@second-memory/shared-types';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsISO8601,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateNested,
} from 'class-validator';

export class SummaryBySessionDto {
  @IsUUID()
  sessionId!: string;
}

class SearchFiltersDto {
  @IsOptional()
  @IsISO8601()
  from?: string;

  @IsOptional()
  @IsISO8601()
  to?: string;

  @IsOptional()
  @IsIn(ENTRY_TYPES)
  entryType?: EntryType;
}

export class CreateMemoryDto {
  @IsIn(['note', 'self_talk'])
  entryType!: 'note' | 'self_talk';

  @IsString()
  @MinLength(1)
  @MaxLength(10000)
  content!: string;

  @IsOptional()
  @IsISO8601()
  occurredAt?: string;

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  tags?: string[];

  @IsOptional()
  @IsString()
  @MaxLength(128)
  idempotencyKey?: string;

  @IsOptional()
  @IsBoolean()
  includeContext?: boolean;
}

export class CreateInternalMemoryDto {
  @IsIn(['conversation_summary', 'email', 'calendar_event'])
  entryType!: 'conversation_summary' | 'email' | 'calendar_event';

  @IsString()
  @MinLength(1)
  @MaxLength(10000)
  content!: string;

  @IsOptional()
  @IsISO8601()
  occurredAt?: string;

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  sourceReferences?: string[];

  @IsOptional()
  @IsString()
  @MaxLength(128)
  idempotencyKey?: string;
}

export class UpdateInternalMemoryDto {
  @IsString()
  @MinLength(1)
  @MaxLength(10000)
  content!: string;

  @IsOptional()
  @IsISO8601()
  occurredAt?: string;

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  sourceReferences?: string[];
}

export class ListMemoriesQueryDto {
  @IsOptional()
  @IsISO8601()
  from?: string;

  @IsOptional()
  @IsISO8601()
  to?: string;

  @IsOptional()
  @IsIn(ENTRY_TYPES)
  entryType?: EntryType;

  @IsOptional()
  @IsString()
  @MaxLength(256)
  keyword?: string;

  @IsOptional()
  @IsString()
  cursor?: string;

  @IsOptional()
  pageSize?: number;
}

export class FetchMemoriesByIdsDto {
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(10)
  @IsUUID('all', { each: true })
  memoryIds!: string[];
}

export class SearchMemoriesDto {
  @IsString()
  @MinLength(1)
  @MaxLength(2000)
  query!: string;

  @IsOptional()
  topK?: number;

  @IsOptional()
  @ValidateNested()
  @Type(() => SearchFiltersDto)
  filters?: SearchFiltersDto;
}

export class ExternalSearchMemoriesDto {
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @MinLength(1)
  @MaxLength(2000)
  query!: string;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(50)
  topK?: number;
}
