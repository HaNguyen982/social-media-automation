import { NextRequest, NextResponse } from "next/server";
import { validateAdminAuth } from "@/lib/admin-auth";
import { getInternalApiKey, getServerBackendUrl } from "@/lib/server-api-client";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  if (!(await validateAdminAuth(request)).authenticated) {
    return NextResponse.json({ message: "Cần đăng nhập quản trị." }, { status: 401 });
  }
  const { id } = await context.params;
  if (!/^[a-f0-9]{24}$/i.test(id)) return NextResponse.json({ message: "Không tìm thấy ảnh." }, { status: 404 });
  const key = getInternalApiKey();
  if (!key) return NextResponse.json({ message: "Máy chủ chưa cấu hình kết nối Backend." }, { status: 503 });
  try {
    const upstream = await fetch(`${getServerBackendUrl()}/api/contents/${id}/image`, {
      headers: { "x-api-key": key, accept: "image/jpeg, image/png" },
      redirect: "error",
      cache: "no-store",
    });
    if (!upstream.ok) return NextResponse.json({ message: "Backend không trả được ảnh bài viết." }, { status: upstream.status });
    const contentType = upstream.headers.get("content-type")?.split(";")[0].toLowerCase();
    if (contentType !== "image/jpeg" && contentType !== "image/png") {
      return NextResponse.json({ message: "Backend trả định dạng ảnh không được hỗ trợ." }, { status: 502 });
    }
    const headers = new Headers({
      "content-type": contentType,
      "cache-control": "private, no-store",
      "x-content-type-options": "nosniff",
    });
    const length = upstream.headers.get("content-length");
    if (length && /^\d+$/.test(length)) headers.set("content-length", length);
    return new NextResponse(upstream.body, { status: 200, headers });
  } catch {
    return NextResponse.json({ message: "Không tải được ảnh từ Backend." }, { status: 503 });
  }
}
