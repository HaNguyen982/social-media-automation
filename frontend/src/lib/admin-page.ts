import "server-only";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { ADMIN_COOKIE_NAME, getAdminSecret, verifySessionToken } from "@/lib/admin-auth";

export async function requireAdminPage(path: string) {
  const secret = getAdminSecret();
  const token = (await cookies()).get(ADMIN_COOKIE_NAME)?.value;
  if (!secret || !token || !(await verifySessionToken(token, secret)).valid) redirect(`/login?from=${encodeURIComponent(path)}`);
}
