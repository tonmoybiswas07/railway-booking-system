export const ROLES = ["passenger", "admin", "super_admin"] as const;

export type Role = (typeof ROLES)[number];

export const isRole = (value: string): value is Role => ROLES.includes(value as Role);
