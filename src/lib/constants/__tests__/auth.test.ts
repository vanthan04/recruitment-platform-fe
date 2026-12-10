describe("auth cookie options", () => {
  const originalEnv = process.env;

  beforeEach(() => {
    jest.resetModules();
  });

  afterEach(() => {
    process.env = originalEnv;
  });

  // The module reads COOKIE_DOMAIN at import time, so each case re-requires it.
  function load() {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    return require("@/lib/constants/auth") as typeof import("@/lib/constants/auth");
  }

  it("scopes both cookies, and their deletion, to COOKIE_DOMAIN when set", () => {
    process.env = { ...originalEnv, COOKIE_DOMAIN: "example.com" };
    const auth = load();

    expect(auth.ACCESS_TOKEN_COOKIE_OPTIONS.domain).toBe("example.com");
    expect(auth.REFRESH_TOKEN_COOKIE_OPTIONS.domain).toBe("example.com");
    expect(auth.authCookieDeletion(auth.ACCESS_TOKEN_COOKIE)).toEqual({
      name: "access_token",
      path: "/",
      domain: "example.com",
    });
  });

  it("keeps cookies host-only when COOKIE_DOMAIN is unset or empty", () => {
    process.env = { ...originalEnv, COOKIE_DOMAIN: "" };
    const auth = load();

    expect(auth.ACCESS_TOKEN_COOKIE_OPTIONS.domain).toBeUndefined();
    expect(auth.authCookieDeletion(auth.REFRESH_TOKEN_COOKIE).domain).toBeUndefined();
  });
});
