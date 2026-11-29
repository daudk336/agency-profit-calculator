import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import type { VercelRequest } from "@vercel/node";

export interface AgencySession {
  agencyId: string;
  connectionId: string;
  expiresAt: number;
}

function secret(): Buffer {
  const value = process.env.SESSION_SECRET ?? "";
  if (!/^[a-fA-F0-9]{64}$/.test(value)) {
    throw new Error("SESSION_SECRET must be a 32-byte hex key");
  }
  return Buffer.from(value, "hex");
}

function signature(value: string): string {
  return createHmac("sha256", secret()).update(value).digest("base64url");
}

function safeEqual(left: string, right: string): boolean {
  const a = Buffer.from(left);
  const b = Buffer.from(right);
  return a.length === b.length && timingSafeEqual(a, b);
}

export function createOAuthState(): { state: string; nonce: string } {
  const nonce = randomBytes(32).toString("base64url");
  return { nonce, state: `${nonce}.${signature(`oauth:${nonce}`)}` };
}

export function verifyOAuthState(state: string, cookieNonce: string): boolean {
  const [nonce, suppliedSignature, extra] = state.split(".");
  return Boolean(
    nonce &&
    suppliedSignature &&
    !extra &&
    nonce === cookieNonce &&
    safeEqual(suppliedSignature, signature(`oauth:${nonce}`)),
  );
}

export function createAgencySession(agencyId: string, connectionId: string, ttlMs = 30 * 24 * 60 * 60 * 1000): string {
  const payload = Buffer.from(JSON.stringify({
    agencyId,
    connectionId,
    expiresAt: Date.now() + Math.max(60_000, Math.min(ttlMs, 30 * 24 * 60 * 60 * 1000)),
  })).toString("base64url");
  return `${payload}.${signature(`session:${payload}`)}`;
}

function cookieValue(request: VercelRequest, name: string): string | null {
  const header = request.headers.cookie ?? "";
  for (const part of header.split(";")) {
    const [key, ...value] = part.trim().split("=");
    if (key === name) return decodeURIComponent(value.join("="));
  }
  return null;
}

export function getAgencySession(request: VercelRequest): AgencySession | null {
  const authorization = request.headers.authorization ?? "";
  const bearer = authorization.startsWith("Bearer ") ? authorization.slice(7) : null;
  const token = bearer || cookieValue(request, "agency_session");
  if (!token) return null;

  const [payload, suppliedSignature, extra] = token.split(".");
  if (!payload || !suppliedSignature || extra) return null;

  try {
    if (!safeEqual(suppliedSignature, signature(`session:${payload}`))) return null;
    const session = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as AgencySession;
    if (
      typeof session.agencyId !== "string" ||
      typeof session.connectionId !== "string" ||
      typeof session.expiresAt !== "number" ||
      session.expiresAt <= Date.now()
    ) return null;
    return session;
  } catch {
    return null;
  }
}

export function clearOAuthStateCookie(secure: boolean): string {
  return `ghl_oauth_state=; HttpOnly; SameSite=Lax; Path=/api/ghl/callback; Max-Age=0${secure ? "; Secure" : ""}`;
}

export function buildCookie(name: string, value: string, options: {
  path: string;
  maxAge: number;
  secure: boolean;
}): string {
  return `${name}=${encodeURIComponent(value)}; HttpOnly; SameSite=Lax; Path=${options.path}; Max-Age=${options.maxAge}${options.secure ? "; Secure" : ""}`;
}

export function readOAuthStateCookie(request: VercelRequest): string | null {
  return cookieValue(request, "ghl_oauth_state");
}
