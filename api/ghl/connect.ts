import type { VercelRequest, VercelResponse } from "@vercel/node";
import { buildCookie, createOAuthState } from "../_lib/session.js";

const AUTH_URL = "https://marketplace.gohighlevel.com/v2/oauth/chooselocation";
const REQUIRED_SCOPES = ["locations.readonly", "wallet.readonly"];

export default function handler(req: VercelRequest, res: VercelResponse): void {
  res.setHeader("Cache-Control", "no-store");

  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");
    res.status(405).json({ ok: false, error: "Method not allowed" });
    return;
  }

  const { GHL_CLIENT_ID, GHL_REDIRECT_URI, SESSION_SECRET } = process.env;
  if (!GHL_CLIENT_ID || !GHL_REDIRECT_URI || !SESSION_SECRET) {
    res.status(503).json({
      ok: false,
      error: "HighLevel OAuth is not configured on the server yet.",
    });
    return;
  }

  const { state, nonce } = createOAuthState();
  const secure = process.env.NODE_ENV === "production";
  res.setHeader("Set-Cookie", buildCookie("ghl_oauth_state", nonce, {
    path: "/api/ghl/callback",
    maxAge: 600,
    secure,
  }));

  const authorization = new URL(AUTH_URL);
  authorization.searchParams.set("response_type", "code");
  authorization.searchParams.set("client_id", GHL_CLIENT_ID);
  authorization.searchParams.set("redirect_uri", GHL_REDIRECT_URI);
  authorization.searchParams.set("scope", REQUIRED_SCOPES.join(" "));
  authorization.searchParams.set("state", state);
  res.redirect(302, authorization.toString());
}
