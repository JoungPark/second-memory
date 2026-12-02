import type { ResolveIdentityResponse } from '@second-memory/shared-types';

export interface TenantRecord {
  tenantId: string;
  name?: string;
  createdAt: string;
}

export interface AccountRecord extends ResolveIdentityResponse {
  firebaseUid: string;
  email?: string;
  createdAt: string;
}

export interface IdentityRecord {
  account: AccountRecord;
  tenant: TenantRecord;
}

export class IdentityConflictError extends Error {
  constructor() {
    super('Identity records conflict');
  }
}
