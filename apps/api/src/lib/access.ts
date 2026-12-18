import type { Role } from "@railway/shared";

export type Actor = { id: string; role: Role };

export type OwnedResource = { userId: { toString(): string } | string };

export function isOwner(actorId: string, ownerId: string | { toString(): string }): boolean {
  return actorId === ownerId.toString();
}

/**
 * Server-side object-level authorization helper.
 * Admin access is only granted when explicitly allowed (e.g. booking ops);
 * tickets and payments remain owner-only through passenger endpoints.
 */
export function canAccessOwnedResource(
  actor: Actor,
  resource: OwnedResource,
  options: { allowAdmin?: boolean } = {},
): boolean {
  if (isOwner(actor.id, resource.userId)) return true;
  return Boolean(options.allowAdmin && (actor.role === "admin" || actor.role === "super_admin"));
}
