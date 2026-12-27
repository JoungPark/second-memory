export interface ResolveIdentityRequest {
  idToken: string;
}

export interface ResolveIdentityResponse {
  tenantId: string;
  userId: string;
}

export interface RequestContext {
  tenantId: string;
  userId: string;
}
