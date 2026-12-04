import { PostsManager } from "@/components/posts/posts-manager";
import { requireAdminPage } from "@/lib/admin-page";
import { serverRequest } from "@/lib/server-api-client";
import { ContentItem } from "@/types/content";

export const dynamic = "force-dynamic";

export default async function PostsPage() {
  await requireAdminPage("/posts");
  try {
    return <PostsManager initialPosts={await serverRequest<ContentItem[]>("/contents")} initialError={null} />;
  } catch {
    return <PostsManager initialPosts={[]} initialError="Không đọc được bài viết từ Backend." />;
  }
}
