export const ACCESS_TOKEN_COOKIE = "access_token";
export const REFRESH_TOKEN_COOKIE = "refresh_token";

const ACCESS_TOKEN_MAX_AGE = 15 * 60; // 15 minutes — matches the backend's access token expiry
const REFRESH_TOKEN_MAX_AGE = 60 * 60 * 24 * 7; // 7 days — matches the backend's refresh token expiry

// The chat and assistant sockets connect from the browser straight to the
// backend's origin (NEXT_PUBLIC_BACKEND_URL) and authenticate with the
// `access_token` cookie. A cookie set here without a Domain is host-only:
// the browser keeps it to this app's host and never sends it to the API's,
// so the sockets are rejected whenever the two hosts differ. Locally that
// never shows (cookies ignore ports, localhost:3000 and localhost:8080 share
// them); in production it needs both hosts under one parent domain
// (app.example.com + api.example.com) and COOKIE_DOMAIN set to that parent
// (example.com). Unset, cookies stay host-only, as before.
const COOKIE_DOMAIN = process.env.COOKIE_DOMAIN || undefined;

const BASE_COOKIE_OPTIONS = {
  httpOnly: true,
  secure: process.env.NODE_ENV === "production",
  sameSite: "lax" as const,
  path: "/",
  domain: COOKIE_DOMAIN,
};

export const ACCESS_TOKEN_COOKIE_OPTIONS = {
  ...BASE_COOKIE_OPTIONS,
  maxAge: ACCESS_TOKEN_MAX_AGE,
};

export const REFRESH_TOKEN_COOKIE_OPTIONS = {
  ...BASE_COOKIE_OPTIONS,
  maxAge: REFRESH_TOKEN_MAX_AGE,
};

// A browser only deletes a cookie when the deletion names the same Domain
// and Path it was set with — cookies().delete(name) alone would leave a
// COOKIE_DOMAIN cookie in place and the user still logged in.
export function authCookieDeletion(name: string) {
  return { name, path: BASE_COOKIE_OPTIONS.path, domain: COOKIE_DOMAIN };
}
