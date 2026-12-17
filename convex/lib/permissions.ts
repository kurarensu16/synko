import { hasMinRole, type ActorType, type McpTokenScope, type OrgRole } from '@synko/shared';
import type { Id } from '../_generated/dataModel';
import { appError } from './errors';

export interface ServiceContext {
  userId: Id<'users'>;
  profileId: Id<'profiles'>;
  organizationId: Id<'organizations'>;
  role: OrgRole;
  actorType: ActorType;
  mcpTokenId?: Id<'mcpTokens'>;
  tokenScopes?: readonly McpTokenScope[];
  allowedProjectIds?: readonly Id<'projects'>[] | null;
  projectRoles?: Record<string, OrgRole>;
}

export interface PermissionCheckOptions {
  minRole: OrgRole;
  scope?: McpTokenScope;
  projectId?: Id<'projects'>;
}

/**
 * Returns true if the caller is a human user (whose workspace role already grants access)
 * or an MCP agent whose token explicitly includes the requested scope.
 */
export function hasScope(serviceCtx: ServiceContext, scope: McpTokenScope): boolean {
  if (serviceCtx.actorType !== 'agent') return true;
  return (serviceCtx.tokenScopes ?? []).includes(scope);
}

/**
 * Resolves the caller's effective role for a specific project (or workspace if omitted).
 * Workspace owners always retain 'owner' across all projects in their workspace.
 */
export function getEffectiveRole(
  serviceCtx: ServiceContext,
  projectId?: Id<'projects'>,
): OrgRole {
  if (serviceCtx.role === 'owner') return 'owner';
  if (projectId && serviceCtx.projectRoles && serviceCtx.projectRoles[projectId]) {
    return serviceCtx.projectRoles[projectId]!;
  }
  return serviceCtx.role;
}

/**
 * Enforces workspace + per-project RBAC + MCP token scope + project allowlist.
 * Effective agent permission is always intersection(effectiveRole, tokenScopes, allowedProjectIds).
 */
export function assertPermission(
  serviceCtx: ServiceContext,
  options: PermissionCheckOptions,
): void {
  if (options.projectId) {
    assertProjectAccess(serviceCtx, options.projectId);
  }

  const effectiveRole = getEffectiveRole(serviceCtx, options.projectId);
  if (!hasMinRole(effectiveRole, options.minRole)) {
    throw appError(
      'FORBIDDEN',
      options.projectId
        ? `Action requires project role '${options.minRole}' or higher.`
        : `Action requires workspace role '${options.minRole}' or higher.`,
    );
  }

  if (serviceCtx.actorType === 'agent' && options.scope) {
    const scopes = serviceCtx.tokenScopes ?? [];
    if (!scopes.includes(options.scope)) {
      throw appError(
        'FORBIDDEN',
        `MCP token is missing required scope '${options.scope}'.`,
      );
    }
  }
}

export function assertProjectAccess(
  serviceCtx: ServiceContext,
  projectId: Id<'projects'>,
): void {
  if (
    serviceCtx.allowedProjectIds !== undefined &&
    serviceCtx.allowedProjectIds !== null &&
    !serviceCtx.allowedProjectIds.includes(projectId)
  ) {
    // Return NOT_FOUND rather than FORBIDDEN so unlisted project IDs cannot be enumerated.
    throw appError('NOT_FOUND', 'Project not found.');
  }
}

/**
 * Verifies tenant isolation on every fetched document.
 * Always throws NOT_FOUND (never FORBIDDEN) on cross-organization access to prevent ID enumeration.
 */
export function assertOrgOwnership<T extends { organizationId: Id<'organizations'> }>(
  doc: T | null,
  serviceCtx: ServiceContext,
  entityLabel = 'Resource',
): T {
  if (!doc || doc.organizationId !== serviceCtx.organizationId) {
    throw appError('NOT_FOUND', `${entityLabel} not found.`);
  }
  return doc;
}
