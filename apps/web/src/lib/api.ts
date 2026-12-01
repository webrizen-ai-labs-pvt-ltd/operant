import type { PermissionSet, Pillar, Terms } from "@operant/core";
import { useQuery } from "@tanstack/react-query";

export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly issues?: { path: string; message: string }[],
  ) {
    super(message);
  }
}

export async function api<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  if (init.body && !(init.body instanceof FormData)) headers.set("content-type", "application/json");
  const res = await fetch(path.startsWith("/") ? path : `/api/v1/${path}`, { ...init, headers, credentials: "same-origin" });
  if (!res.ok) {
    const body = (await res.json().catch(() => ({}))) as { error?: string; issues?: { path: string; message: string }[] };
    throw new ApiError(res.status, body.error ?? `Request failed (${res.status})`, body.issues);
  }
  if (res.status === 204) return undefined as T;
  return (await res.json()) as T;
}

export interface Me {
  edition: "cloud" | "offline";
  /** auth: Webrizen SSO, or an Operant account (email and password). */
  user: { id: string; email: string; name: string; image: string | null; auth: "webrizen" | "local" };
  org: {
    id: string;
    name: string;
    slug: string;
    logo: string | null;
    /** "owner" or "admin" from Webrizen; empty for everyone else. */
    roles: string[];
    /** Their Operant role; null for owners and admins, who can do everything. */
    roleName: string | null;
    permissions: PermissionSet;
    /** webrizen: people and admins come from a Webrizen organization. operant: managed in Operant only. */
    managedBy: "webrizen" | "operant";
  };
  settings: {
    terms: Terms;
    enabledPillars: Pillar[];
    timezone: string;
    currency: string;
    workWeek: number[];
  };
}

export function useMe() {
  return useQuery({
    queryKey: ["me"],
    queryFn: () => api<Me>("me"),
    retry: (count, err) => !(err instanceof ApiError && (err.status === 401 || err.status === 403)) && count < 2,
    staleTime: 60_000,
  });
}

export interface AuthConfig {
  /** Webrizen SSO is set up. */
  sso: boolean;
  /** Local development: sign in as a demo owner. */
  devAuth: boolean;
  /** Operant accounts (email and password). */
  password: boolean;
  /** Anyone can create an account and organization (otherwise: invitations only). */
  signUp: boolean;
}

export function useAuthConfig() {
  return useQuery({
    queryKey: ["auth-config"],
    queryFn: () => api<AuthConfig>("/auth/config"),
    staleTime: Infinity,
  });
}

/** Operant account endpoints (email and password sign-in). */
export function accountApi<T = { ok: boolean }>(path: string, body?: unknown, method?: string) {
  return api<T>(`/auth/local/${path}`, {
    method: method ?? (body === undefined ? "GET" : "POST"),
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

/** The message to show for a failed request: the first field problem, else the error. */
export function errorText(e: unknown) {
  if (e instanceof ApiError) return e.issues?.[0]?.message ?? e.message;
  return e instanceof Error ? e.message : "Something went wrong";
}

export interface AccountOrg {
  id: string;
  name: string;
  slug: string;
  current: boolean;
  blocked: boolean;
  role: string;
}

/** The signed-in Operant account and its organizations. Fails (401) for Webrizen sessions. */
export function useAccount(enabled = true) {
  return useQuery({
    queryKey: ["account"],
    queryFn: () => accountApi<{ user: { id: string; email: string; name: string }; orgs: AccountOrg[]; canCreateOrganizations: boolean }>("account"),
    enabled,
    retry: false,
  });
}

export function signIn(returnTo = window.location.pathname + window.location.search, prompt?: string) {
  const params = new URLSearchParams({ returnTo });
  if (prompt) params.set("prompt", prompt);
  window.location.href = `/auth/login?${params}`;
}

export async function signOut() {
  const { redirect } = await api<{ redirect: string }>("/auth/logout", { method: "POST" });
  window.location.href = redirect;
}
