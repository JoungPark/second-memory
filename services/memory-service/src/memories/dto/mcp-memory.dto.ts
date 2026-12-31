import type { CreateMcpMemoryRequest, SearchMcpMemoriesRequest } from '@second-memory/shared-types';
import { Transform } from 'class-transformer';
import { IsInt, IsOptional, IsString, Matches, Max, MaxLength, Min, MinLength } from 'class-validator';

export class CreateMcpMemoryDto implements CreateMcpMemoryRequest {
  @IsString()
  @MinLength(1)
  @MaxLength(10000)
  @Matches(/\S/, { message: 'content must contain at least one non-whitespace character' })
  content!: string;

  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(128)
  @Matches(/\S/, { message: 'idempotencyKey must contain at least one non-whitespace character' })
  idempotencyKey?: string;
}

export class SearchMcpMemoriesDto implements SearchMcpMemoriesRequest {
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
