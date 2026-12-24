import type { GmailSyncRequest } from '@second-memory/shared-types';
import { IsUUID } from 'class-validator';

export class GmailSyncDto implements GmailSyncRequest {
  @IsUUID()
  connectionId!: string;
}
