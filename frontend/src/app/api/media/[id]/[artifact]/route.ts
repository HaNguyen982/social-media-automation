import { NextRequest, NextResponse } from "next/server";
import { validateAdminAuth } from "@/lib/admin-auth";
import { getInternalApiKey, getServerBackendUrl } from "@/lib/server-api-client";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest, context: { params: Promise<{ id: string; artifact: string }> }) {
  if (!(await validateAdminAuth(request)).authenticated) return NextResponse.json({ message: "Cần đăng nhập quản trị." }, { status: 401 });
  const { id, artifact } = await context.params;
  if (!/^[a-f0-9]{24}$/i.test(id) || !["video", "captions"].includes(artifact)) {
    return NextResponse.json({ message: "Không tìm thấy tệp." }, { status: 404 });
  }
  const key = getInternalApiKey();
  if (!key) return NextResponse.json({ message: "Máy chủ chưa cấu hình kết nối media." }, { status: 503 });
  const headers = new Headers({ "x-api-key": key });
  const range = request.headers.get("range");
  if (range) headers.set("range", range);
  try {
    const upstream = await fetch(`${getServerBackendUrl()}/api/media/${id}/file/${artifact}`, {
      headers, redirect: "error", cache: "no-store", signal: request.signal,
    });
    const output = new Headers({ "cache-control": "private, no-store", "x-content-type-options": "nosniff" });
    for (const name of ["content-type", "content-length", "accept-ranges", "content-range"]) {
      const value = upstream.headers.get(name);
      if (value) output.set(name, value);
    }
    return new NextResponse(upstream.body, { status: upstream.status, headers: output });
  } catch {
    return NextResponse.json({ message: "Không tải được tệp media." }, { status: 503 });
  }
}
