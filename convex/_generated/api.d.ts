/* eslint-disable */
/**
 * Generated `api` utility.
 *
 * THIS CODE IS AUTOMATICALLY GENERATED.
 *
 * To regenerate, run `npx convex dev`.
 * @module
 */

import type * as api_activity from "../api/activity.js";
import type * as api_dependencies from "../api/dependencies.js";
import type * as api_documents from "../api/documents.js";
import type * as api_github from "../api/github.js";
import type * as api_mcpTokens from "../api/mcpTokens.js";
import type * as api_organizations from "../api/organizations.js";
import type * as api_projects from "../api/projects.js";
import type * as api_reporting from "../api/reporting.js";
import type * as api_tasks from "../api/tasks.js";
import type * as auth from "../auth.js";
import type * as domain_activity from "../domain/activity.js";
import type * as domain_comments from "../domain/comments.js";
import type * as domain_dependencies from "../domain/dependencies.js";
import type * as domain_documents from "../domain/documents.js";
import type * as domain_github from "../domain/github.js";
import type * as domain_githubNode from "../domain/githubNode.js";
import type * as domain_invites from "../domain/invites.js";
import type * as domain_labels from "../domain/labels.js";
import type * as domain_mcpTokens from "../domain/mcpTokens.js";
import type * as domain_notifications from "../domain/notifications.js";
import type * as domain_organizations from "../domain/organizations.js";
import type * as domain_planning from "../domain/planning.js";
import type * as domain_projectLifecycle from "../domain/projectLifecycle.js";
import type * as domain_projectMembers from "../domain/projectMembers.js";
import type * as domain_projects from "../domain/projects.js";
import type * as domain_reporting from "../domain/reporting.js";
import type * as domain_tasks from "../domain/tasks.js";
import type * as http from "../http.js";
import type * as lib_activity from "../lib/activity.js";
import type * as lib_context from "../lib/context.js";
import type * as lib_crypto from "../lib/crypto.js";
import type * as lib_errors from "../lib/errors.js";
import type * as lib_permissions from "../lib/permissions.js";
import type * as lib_rateLimit from "../lib/rateLimit.js";
import type * as lib_validators from "../lib/validators.js";
import type * as mcp_prompts from "../mcp/prompts.js";
import type * as mcp_resources from "../mcp/resources.js";
import type * as mcp_server from "../mcp/server.js";
import type * as mcp_tools from "../mcp/tools.js";
import type * as users from "../users.js";

import type {
  ApiFromModules,
  FilterApi,
  FunctionReference,
} from "convex/server";

declare const fullApi: ApiFromModules<{
  "api/activity": typeof api_activity;
  "api/dependencies": typeof api_dependencies;
  "api/documents": typeof api_documents;
  "api/github": typeof api_github;
  "api/mcpTokens": typeof api_mcpTokens;
  "api/organizations": typeof api_organizations;
  "api/projects": typeof api_projects;
  "api/reporting": typeof api_reporting;
  "api/tasks": typeof api_tasks;
  auth: typeof auth;
  "domain/activity": typeof domain_activity;
  "domain/comments": typeof domain_comments;
  "domain/dependencies": typeof domain_dependencies;
  "domain/documents": typeof domain_documents;
  "domain/github": typeof domain_github;
  "domain/githubNode": typeof domain_githubNode;
  "domain/invites": typeof domain_invites;
  "domain/labels": typeof domain_labels;
  "domain/mcpTokens": typeof domain_mcpTokens;
  "domain/notifications": typeof domain_notifications;
  "domain/organizations": typeof domain_organizations;
  "domain/planning": typeof domain_planning;
  "domain/projectLifecycle": typeof domain_projectLifecycle;
  "domain/projectMembers": typeof domain_projectMembers;
  "domain/projects": typeof domain_projects;
  "domain/reporting": typeof domain_reporting;
  "domain/tasks": typeof domain_tasks;
  http: typeof http;
  "lib/activity": typeof lib_activity;
  "lib/context": typeof lib_context;
  "lib/crypto": typeof lib_crypto;
  "lib/errors": typeof lib_errors;
  "lib/permissions": typeof lib_permissions;
  "lib/rateLimit": typeof lib_rateLimit;
  "lib/validators": typeof lib_validators;
  "mcp/prompts": typeof mcp_prompts;
  "mcp/resources": typeof mcp_resources;
  "mcp/server": typeof mcp_server;
  "mcp/tools": typeof mcp_tools;
  users: typeof users;
}>;

/**
 * A utility for referencing Convex functions in your app's public API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = api.myModule.myFunction;
 * ```
 */
export declare const api: FilterApi<
  typeof fullApi,
  FunctionReference<any, "public">
>;

/**
 * A utility for referencing Convex functions in your app's internal API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = internal.myModule.myFunction;
 * ```
 */
export declare const internal: FilterApi<
  typeof fullApi,
  FunctionReference<any, "internal">
>;

export declare const components: {
  auth: import("@convex-dev/auth/_generated/component.js").ComponentApi<"auth">;
  authPassword: import("@convex-dev/auth/components/password/_generated/component.js").ComponentApi<"authPassword">;
  authUsername: import("@convex-dev/auth/components/username/_generated/component.js").ComponentApi<"authUsername">;
  rateLimiter: import("@convex-dev/rate-limiter/_generated/component.js").ComponentApi<"rateLimiter">;
};
