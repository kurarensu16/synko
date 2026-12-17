import type { McpTokenScope, OrgRole } from './constants.js';

export const ORG_ROLE_RANK: Record<OrgRole, number> = {
  viewer: 0,
  member: 1,
  admin: 2,
  owner: 3,
};

export function hasMinRole(actual: OrgRole, required: OrgRole): boolean {
  return ORG_ROLE_RANK[actual] >= ORG_ROLE_RANK[required];
}

export const MCP_SCOPE_MIN_ROLE: Record<McpTokenScope, OrgRole> = {
  'projects:read': 'viewer',
  'projects:write': 'admin',
  'tasks:read': 'viewer',
  'tasks:draft': 'member',
  'tasks:write': 'member',
  'documents:read': 'viewer',
  'documents:write': 'member',
  'github:read': 'viewer',
  'github:write': 'member',
};

export function getAllowedScopesForRole(role: OrgRole): McpTokenScope[] {
  return (Object.keys(MCP_SCOPE_MIN_ROLE) as McpTokenScope[]).filter((scope) =>
    hasMinRole(role, MCP_SCOPE_MIN_ROLE[scope]),
  );
}

/**
 * Ensures a user cannot mint an MCP token with scopes above their own workspace role.
 */
export function findDisallowedScopes(
  role: OrgRole,
  requestedScopes: readonly McpTokenScope[],
): McpTokenScope[] {
  return requestedScopes.filter(
    (scope) => !hasMinRole(role, MCP_SCOPE_MIN_ROLE[scope]),
  );
}
