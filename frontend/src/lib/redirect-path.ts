export function adminReturnPath(path: string | null): string {
  return path && /^\/(?!\/)[a-z0-9/-]*$/i.test(path) && path !== "/login" ? path : "/posts";
}
