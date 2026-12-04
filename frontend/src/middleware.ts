import { NextRequest, NextResponse } from "next/server";
import {
  ADMIN_COOKIE_NAME,
  getAdminSecret,
  verifySessionToken,
} from "@/lib/admin-auth";
import { adminReturnPath } from "@/lib/redirect-path";

export const config = {
  matcher: [
    "/posts/:path*",
    "/generator/:path*",
    "/",
    "/calendar",
    "/knowledge",
    "/media",
    "/workflows",
    "/accounts",
    "/logs",
    "/settings",
    "/login",
  ],
};

export async function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;
  const secret = getAdminSecret();

  const isLoginPage = pathname === "/login";

  let isAuthenticated = false;

  const sessionCookie = request.cookies.get(ADMIN_COOKIE_NAME)?.value;
  if (sessionCookie && secret) {
    const verification = await verifySessionToken(sessionCookie, secret);
    isAuthenticated = verification.valid;
  }

  // 1. Unauthenticated users accessing protected write pages are redirected to /login
  if (!isLoginPage && !isAuthenticated) {
    const loginUrl = new URL("/login", request.url);
    loginUrl.searchParams.set("from", pathname);
    const response = NextResponse.redirect(loginUrl);
    if (sessionCookie) {
      // Clear invalid, tampered, or expired session cookie
      response.cookies.delete(ADMIN_COOKIE_NAME);
    }
    return response;
  }

  // 2. Already-authenticated users accessing /login are redirected to their destination or /posts
  if (isLoginPage && isAuthenticated) {
    const from = adminReturnPath(request.nextUrl.searchParams.get("from"));
    const redirectUrl = new URL(from, request.url);
    return NextResponse.redirect(redirectUrl);
  }

  return NextResponse.next();
}
