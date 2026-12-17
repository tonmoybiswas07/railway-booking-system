import { apiFetch } from "./api";

export type Role = "passenger" | "admin" | "super_admin";

export type AuthUser = {
  id: string;
  name: string;
  email: string;
  phone?: string;
  role: Role;
  status: "active" | "inactive" | "locked";
};

type AuthResponse = { data: { user: AuthUser } };

export async function register(input: {
  name: string;
  email: string;
  phone?: string;
  password: string;
}) {
  return apiFetch<AuthResponse>("/auth/register", {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export async function login(input: { email: string; password: string }) {
  return apiFetch<AuthResponse>("/auth/login", {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export async function logout() {
  return apiFetch<{ data: { success: boolean } }>("/auth/logout", { method: "POST" });
}

export async function getMe() {
  return apiFetch<AuthResponse>("/auth/me");
}
