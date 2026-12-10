"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { api } from "@/lib/api";
import { ApiError } from "@/lib/api/error";
import {
  ACCESS_TOKEN_COOKIE,
  ACCESS_TOKEN_COOKIE_OPTIONS,
  REFRESH_TOKEN_COOKIE,
  REFRESH_TOKEN_COOKIE_OPTIONS,
  authCookieDeletion,
} from "@/lib/constants/auth";
import { AUTH_ENDPOINT, FILE_ENDPOINT, USER_ENDPOINT } from "@/lib/constants/endpoint";
import { PATH } from "@/lib/constants/path";
import {
  needsRecruiterOnboarding,
  toAuthTokens,
  type AuthTokens,
  type AuthTokensWire,
  type AuthUser,
  type ChangePasswordInput,
  type ForgotPasswordInput,
  type LoginInput,
  type RegisterInput,
  type ResetPasswordInput,
  type UpdateProfileInput,
  type VerifyEmailInput,
} from "@/lib/types/auth";
import { getCookies } from "@/lib/utils/http";

export async function register(input: RegisterInput): Promise<void> {
  await api.post(AUTH_ENDPOINT.REGISTER, input, { skipAuth: true });
  redirect(`${PATH.VERIFY_EMAIL}?email=${encodeURIComponent(input.email)}`);
}

export async function verifyEmail(input: VerifyEmailInput): Promise<void> {
  await api.post(AUTH_ENDPOINT.VERIFY, input, { skipAuth: true });
  redirect(PATH.LOGIN);
}

export async function login(input: LoginInput): Promise<void> {
  const wire = await api.post<AuthTokensWire>(AUTH_ENDPOINT.LOGIN, input, { skipAuth: true });
  const tokens = toAuthTokens(wire);
  const cookieStore = await getCookies();
  cookieStore.set(ACCESS_TOKEN_COOKIE, tokens.accessToken, ACCESS_TOKEN_COOKIE_OPTIONS);
  cookieStore.set(REFRESH_TOKEN_COOKIE, tokens.refreshToken, REFRESH_TOKEN_COOKIE_OPTIONS);
  // Without this, the client Router Cache can still hold the logged-out
  // render of the shared (main) layout (Header) from before login — e.g. the
  // user browsed /jobs while unauthenticated, then redirect() below reuses
  // that cached entry instead of refetching, so the header stays stuck on
  // "Đăng nhập/Đăng ký" until a manual refresh.
  revalidatePath("/", "layout");

  const user = await getCurrentUser();
  if (user && needsRecruiterOnboarding(user)) {
    redirect(PATH.ONBOARDING);
  }
  redirect(PATH.JOBS);
}

// Deliberately does NOT touch cookies or redirect() itself — it's called
// from the /auth/callback Route Handler, which needs to attach the Set-Cookie
// headers to the exact NextResponse it returns. Staging cookies via
// next/headers cookies() and then calling next/navigation's redirect() from
// inside a "use server" function invoked as a plain function call (not
// through a client form/transition) isn't a reliable way to get that
// Set-Cookie onto the resulting redirect — that combo is only well-supported
// for Server Actions dispatched from a Client Component. The Route Handler
// builds the response explicitly instead; see callback/route.ts.
export async function exchangeSocialCode(
  code: string,
): Promise<{ tokens: AuthTokens; user: AuthUser | null }> {
  const wire = await api.post<AuthTokensWire>(AUTH_ENDPOINT.SOCIAL_EXCHANGE, { code }, { skipAuth: true });
  const tokens = toAuthTokens(wire);

  const user = await api
    .get<AuthUser>(USER_ENDPOINT.ME, {
      skipAuth: true,
      headers: { Authorization: `Bearer ${tokens.accessToken}` },
    })
    .catch(() => null);

  return { tokens, user };
}

export async function logout(): Promise<void> {
  const cookieStore = await getCookies();
  const refreshToken = cookieStore.get(REFRESH_TOKEN_COOKIE)?.value;

  if (refreshToken) {
    // Best-effort: revoke the session server-side. Cookies are cleared
    // locally either way, so a failed/expired-token call doesn't strand the
    // user in a "logged in" state.
    await api.post(AUTH_ENDPOINT.LOGOUT, { refreshToken }).catch(() => undefined);
  }

  cookieStore.delete(authCookieDeletion(ACCESS_TOKEN_COOKIE));
  cookieStore.delete(authCookieDeletion(REFRESH_TOKEN_COOKIE));
  revalidatePath("/", "layout");
  redirect(PATH.LOGIN);
}

export async function logoutAll(): Promise<void> {
  // Revokes every refresh token for this user server-side — best-effort,
  // same reasoning as logout() above.
  await api.post(AUTH_ENDPOINT.LOGOUT_ALL).catch(() => undefined);

  const cookieStore = await getCookies();
  cookieStore.delete(authCookieDeletion(ACCESS_TOKEN_COOKIE));
  cookieStore.delete(authCookieDeletion(REFRESH_TOKEN_COOKIE));
  revalidatePath("/", "layout");
  redirect(PATH.LOGIN);
}

export async function forgotPassword(input: ForgotPasswordInput): Promise<void> {
  await api.post(AUTH_ENDPOINT.FORGOT_PASSWORD, input, { skipAuth: true });
  redirect(PATH.RESET_PASSWORD);
}

export async function resetPassword(input: ResetPasswordInput): Promise<void> {
  await api.post(AUTH_ENDPOINT.RESET_PASSWORD, input, { skipAuth: true });
  redirect(PATH.LOGIN);
}

export async function updateProfile(input: UpdateProfileInput): Promise<void> {
  await api.patch(USER_ENDPOINT.PROFILE, input);
  revalidatePath(PATH.PROFILE);
}

export async function updateAvatar(formData: FormData): Promise<void> {
  formData.set("folder", "avatars");
  const upload = await api.postForm<{ url: string }>(FILE_ENDPOINT.UPLOAD, formData);
  await api.patch(USER_ENDPOINT.PROFILE, { avatarUrl: upload.url });
  revalidatePath(PATH.PROFILE);
}

export async function changePassword(input: ChangePasswordInput): Promise<void> {
  await api.post(AUTH_ENDPOINT.CHANGE_PASSWORD, input);
}

// --- Read-only — intentional error handling below ---

export async function getCurrentUser(): Promise<AuthUser | null> {
  try {
    return await api.get<AuthUser>(USER_ENDPOINT.ME);
  } catch (error) {
    // Unauthenticated pages call this — a real 401 means "no user", return
    // null instead of crashing. Anything else (a 500, a network timeout, a
    // DNS failure) is not the same thing as "logged out": rethrow so it hits
    // the nearest error.tsx instead of silently rendering every real
    // signed-in user as logged-out during a transient backend hiccup.
    if (error instanceof ApiError && error.status === 401) {
      return null;
    }
    throw error;
  }
}
