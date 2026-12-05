import { PostsManager } from "@/components/posts/posts-manager";
import { requireAdminPage } from "@/lib/admin-page";
import { serverRequest } from "@/lib/server-api-client";
import { ContentItem } from "@/types/content";

export const dynamic = "force-dynamic";

export default async function PostsPage() {
  await requireAdminPage("/posts");
  const result = await serverRequest<ContentItem[]>("/contents").then(
    data => ({ data, error: null }), () => ({ data: [], error: "Không đọc được bài viết từ Backend." }),
  );
  return <PostsManager initialPosts={result.data} initialError={result.error} />;
}
