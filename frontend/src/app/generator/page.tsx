"use client";

import { FormEvent, useEffect, useRef, useState } from "react";
import Link from "next/link";
import Image from "next/image";
import { AlertCircle, ArrowRight, CheckCircle2, FileText, Loader2, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { contentsService } from "@/services/contents.service";
import type { ContentItem, GenerateArticleInput } from "@/types/content";
import { mvpApi } from "@/lib/mvp-api";
import { MvpApiError } from "@/lib/mvp-api";

const quickTopics = [
  "Dinh dưỡng cân bằng cho người trưởng thành",
  "Vận động nhẹ nhàng và sức khỏe tim mạch",
  "Thói quen ngủ lành mạnh",
  "Chăm sóc da nhạy cảm trong thời tiết lạnh",
];

type KnowledgeOption = { _id: string; title: string; revision: string; sourcesVerifiedAt?: string };
type KnowledgeMode = "rag" | "selected";

export default function GeneratorPage() {
  const [topic, setTopic] = useState("");
  const [tier, setTier] = useState<"STANDARD" | "ADVANCED">("STANDARD");
  const [instructions, setInstructions] = useState("");
  const [visualDescription, setVisualDescription] = useState("");
  const [knowledgeMode, setKnowledgeMode] = useState<KnowledgeMode>("rag");
  const [knowledge, setKnowledge] = useState<KnowledgeOption[]>([]);
  const [knowledgeLoading, setKnowledgeLoading] = useState(true);
  const [knowledgeError, setKnowledgeError] = useState("");
  const [knowledgeIds, setKnowledgeIds] = useState<string[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const requestLock = useRef(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState<ContentItem | null>(null);

  useEffect(() => {
    let active = true;
    mvpApi<KnowledgeOption[]>("knowledge")
      .then(rows => { if (active) setKnowledge(rows.filter(row => Boolean(row.sourcesVerifiedAt))); })
      .catch(reason => { if (active) setKnowledgeError(reason instanceof Error ? reason.message : "Không tải được kho tri thức."); })
      .finally(() => { if (active) setKnowledgeLoading(false); });
    return () => { active = false; };
  }, []);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (requestLock.current) return;
    const cleanTopic = topic.trim();
    if (!cleanTopic) { setError("Vui lòng nhập chủ đề bài viết."); return; }
    if (knowledgeMode === "selected" && knowledgeIds.length === 0) {
      setError("Hãy chọn ít nhất một mục đã đối chiếu nguồn, hoặc chuyển sang RAG tự động.");
      return;
    }
    const input: GenerateArticleInput = {
      topic: cleanTopic,
      tier,
      ...(instructions.trim() ? { instructions: instructions.trim() } : {}),
      ...(visualDescription.trim() ? { visualDescription: visualDescription.trim() } : {}),
      ...(knowledgeMode === "selected" ? { knowledgeIds } : {}),
    };
    requestLock.current = true;
    setIsLoading(true);
    setError("");
    setResult(null);
    try {
      setResult(await contentsService.generateArticle(input));
    } catch (reason) {
      const detail = reason instanceof Error ? reason.message : "Backend không trả kết quả.";
      const code = reason instanceof MvpApiError ? reason.code : undefined;
      const actionable = code === "KNOWLEDGE_INDEX_MISSING" ? `Thiếu chỉ mục tri thức. ${detail}` :
        code === "NO_RELEVANT_KNOWLEDGE" ? `Không tìm thấy tri thức đủ liên quan. ${detail}` :
        code === "AI_PROVIDER_UNAVAILABLE" ? `Provider Gemini đang không khả dụng; upstream chưa được sửa bởi thay đổi này. ${detail}` :
        code === "INVALID_GENERATED_OUTPUT" ? `Đầu ra tạo bài không đạt yêu cầu. ${detail}` :
        detail === "Internal server error" ? "Backend gặp lỗi nội bộ khi tạo bài. Kiểm tra log vận hành trước khi gửi lại." : detail;
      setError(`${actionable} Không tự gửi lại; kiểm tra Quản lý bài viết trước lần gửi tiếp theo.`);
    } finally {
      requestLock.current = false;
      setIsLoading(false);
    }
  }

  function reset() {
    if (requestLock.current) return;
    setTopic(""); setTier("STANDARD"); setInstructions(""); setVisualDescription("");
    setKnowledgeMode("rag"); setKnowledgeIds([]); setError(""); setResult(null);
  }

  return <main className="mx-auto max-w-5xl space-y-6">
    <header className="flex flex-col gap-3 border-b border-border/70 pb-4 sm:flex-row sm:items-center sm:justify-between">
      <div>
        <h1 className="flex items-center gap-2 text-xl font-bold sm:text-2xl"><Sparkles className="h-5 w-5 text-indigo-500" />Tạo bài viết kèm ảnh AI</h1>
        <p className="mt-1 text-sm text-muted-foreground">Tạo một bản nháp bài viết sức khỏe và một ảnh minh họa. Backend giữ bài ở trạng thái chờ duyệt.</p>
      </div>
      <Link href="/posts"><Button variant="outline" size="sm"><FileText className="mr-2 h-4 w-4" />Quản lý bài viết</Button></Link>
    </header>

    {error && <div role="alert" className="flex gap-3 rounded-lg border border-rose-500/50 bg-rose-50 p-4 text-sm text-rose-950 dark:bg-rose-950/40 dark:text-rose-100">
      <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" /><div><p>{error}</p><Link className="mt-2 inline-block font-semibold underline" href="/posts">Mở Quản lý bài viết để kiểm tra</Link></div>
    </div>}

    {result && <Card className="border-emerald-500/40">
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base"><CheckCircle2 className="h-5 w-5 text-emerald-600" />Đã tạo bản nháp bài viết kèm ảnh</CardTitle>
        <CardDescription>Trạng thái: Chờ duyệt biên tập (PENDING_REVIEW). Việc đối chiếu nguồn tri thức không phải là phê duyệt y khoa.</CardDescription>
      </CardHeader>
      <CardContent className="grid gap-5 md:grid-cols-[minmax(0,1fr)_minmax(260px,0.8fr)]">
        <div className="space-y-3">
          <div><p className="text-xs text-muted-foreground">Tiêu đề</p><h2 className="text-lg font-semibold">{result.title}</h2></div>
          <div><p className="text-xs text-muted-foreground">Chủ đề</p><p className="text-sm">{result.topic}</p></div>
          <div><p className="mb-1 text-xs text-muted-foreground">Nội dung</p><div className="max-h-72 overflow-y-auto whitespace-pre-wrap rounded-lg border bg-muted/20 p-3 text-sm">{result.body}</div></div>
          {result.generationMetadata?.text && <p className="text-xs text-muted-foreground">Văn bản: {result.generationMetadata.text.provider} · {result.generationMetadata.text.model} · {result.generationMetadata.text.tier}</p>}
          {result.generationMetadata?.image && <p className="text-xs text-muted-foreground">Ảnh: {result.generationMetadata.image.provider} · {result.generationMetadata.image.model}</p>}
          <GroundingList result={result} />
        </div>
        <ArticleImage content={result} large />
      </CardContent>
      <CardFooter className="flex flex-wrap justify-between gap-2 border-t">
        <p className="text-xs text-muted-foreground">Chưa có phê duyệt biên tập hoặc xác minh y khoa tự động.</p>
        <Link href="/posts"><Button size="sm">Mở bài trong Quản lý bài viết<ArrowRight className="ml-2 h-4 w-4" /></Button></Link>
      </CardFooter>
    </Card>}

    <Card>
      <form onSubmit={submit}>
        <CardHeader><CardTitle className="text-base">Thông tin tạo bài</CardTitle><CardDescription>Yêu cầu có thể mất một lúc khi Backend gọi mô hình văn bản và tạo ảnh. Đóng trang không hủy tác vụ phía Backend.</CardDescription></CardHeader>
        <CardContent className="space-y-5">
          <div className="space-y-2">
            <label htmlFor="article-topic" className="text-sm font-medium">Chủ đề bài viết <span className="text-destructive">*</span></label>
            <input id="article-topic" required maxLength={100} value={topic} onChange={event => setTopic(event.target.value)} disabled={isLoading}
              className="w-full rounded-md border bg-background px-3 py-2 text-sm" placeholder="Ví dụ: Thói quen vận động an toàn cho người trưởng thành" />
            <div className="flex flex-wrap gap-2">{quickTopics.map(item => <button type="button" key={item} disabled={isLoading} onClick={() => setTopic(item)} className="rounded-full border px-3 py-1 text-xs hover:bg-muted disabled:opacity-50">{item}</button>)}</div>
          </div>
          <div className="grid gap-4 md:grid-cols-2">
            <div className="space-y-2"><label htmlFor="article-tier" className="text-sm font-medium">Mô hình văn bản</label>
              <select id="article-tier" value={tier} onChange={event => setTier(event.target.value as "STANDARD" | "ADVANCED")} disabled={isLoading} className="w-full rounded-md border bg-background px-3 py-2 text-sm">
                <option value="STANDARD">Standard (mặc định)</option><option value="ADVANCED">Advanced</option>
              </select>
              <p className="text-xs text-muted-foreground">Advanced có thể bị giới hạn hoặc hết thời gian chờ. Hệ thống không tự chuyển sang Standard.</p>
            </div>
            <fieldset disabled={isLoading} className="space-y-2"><legend className="text-sm font-medium">Nguồn tri thức</legend>
              <label className="flex items-start gap-2 text-sm"><input type="radio" checked={knowledgeMode === "rag"} onChange={() => setKnowledgeMode("rag")} />RAG tự động theo chủ đề</label>
              <label className="flex items-start gap-2 text-sm"><input type="radio" checked={knowledgeMode === "selected"} onChange={() => setKnowledgeMode("selected")} />Chọn mục đã đối chiếu nguồn</label>
              {knowledgeMode === "selected" && <div className="max-h-40 space-y-2 overflow-y-auto rounded-md border p-2">
                {knowledgeLoading && <p className="text-xs text-muted-foreground">Đang tải tri thức…</p>}
                {knowledgeError && <p className="text-xs text-rose-700 dark:text-rose-200">Không tải được tri thức: {knowledgeError}</p>}
                {!knowledgeLoading && !knowledgeError && knowledge.length === 0 && <p className="text-xs text-muted-foreground">Chưa có mục nào đã đối chiếu nguồn.</p>}
                {knowledge.map(row => <label key={row._id} className="flex items-start gap-2 text-xs">
                  <input type="checkbox" checked={knowledgeIds.includes(row._id)} disabled={knowledgeIds.length >= 3 && !knowledgeIds.includes(row._id)}
                    onChange={event => setKnowledgeIds(ids => event.target.checked ? [...ids, row._id] : ids.filter(id => id !== row._id))} />{row.title}
                </label>)}
              </div>}
              <p className="text-xs text-muted-foreground">Đối chiếu nguồn xác nhận mục tri thức đã được rà soát; không đồng nghĩa với xác minh y khoa cho bài viết.</p>
            </fieldset>
          </div>
          <div className="space-y-2"><label htmlFor="article-instructions" className="text-sm font-medium">Hướng dẫn thêm (tùy chọn)</label>
            <textarea id="article-instructions" maxLength={2000} rows={4} value={instructions} onChange={event => setInstructions(event.target.value)} disabled={isLoading} className="w-full rounded-md border bg-background px-3 py-2 text-sm" placeholder="Đối tượng độc giả, giọng văn hoặc cấu trúc mong muốn" />
            <p className="text-right text-xs text-muted-foreground">{instructions.length}/2000</p>
          </div>
          <div className="space-y-2"><label htmlFor="article-visual" className="text-sm font-medium">Mô tả hình ảnh (tùy chọn)</label>
            <textarea id="article-visual" maxLength={300} rows={3} value={visualDescription} onChange={event => setVisualDescription(event.target.value)} disabled={isLoading} className="w-full rounded-md border bg-background px-3 py-2 text-sm" placeholder="Bối cảnh hoặc chi tiết hình ảnh mong muốn" />
            <p className="text-right text-xs text-muted-foreground">{visualDescription.length}/300</p>
          </div>
        </CardContent>
        <CardFooter className="flex justify-end gap-2 border-t">
          <Button type="button" variant="outline" onClick={reset} disabled={isLoading}>Đặt lại</Button>
          <Button type="submit" disabled={isLoading || !topic.trim() || (knowledgeMode === "selected" && knowledgeIds.length === 0)}>
            {isLoading ? <><Loader2 className="mr-2 h-4 w-4 animate-spin" />Đang tạo bài và ảnh…</> : <><Sparkles className="mr-2 h-4 w-4" />Tạo bài viết kèm ảnh</>}
          </Button>
        </CardFooter>
      </form>
    </Card>
  </main>;
}

function ArticleImage({ content, large = false }: { content: ContentItem; large?: boolean }) {
  const [failed, setFailed] = useState(false);
  if (!content.generatedImage) return <div className="flex min-h-24 items-center justify-center rounded-md border bg-muted/20 px-3 text-xs text-muted-foreground">Bài cũ chưa có ảnh AI.</div>;
  if (failed) return <div role="status" className="flex min-h-24 items-center justify-center rounded-md border border-amber-500/30 bg-amber-500/5 px-3 text-center text-xs text-muted-foreground">Không tải được ảnh. Làm mới hoặc mở lại bài viết.</div>;
  const naturalWidth = Number.isFinite(content.generatedImage.width) && content.generatedImage.width > 0 ? content.generatedImage.width : 1;
  const naturalHeight = Number.isFinite(content.generatedImage.height) && content.generatedImage.height > 0 ? content.generatedImage.height : 1;
  const width = large ? Math.min(960, naturalWidth) : 80;
  const height = large ? Math.max(1, Math.round(width * naturalHeight / naturalWidth)) : 64;
  return <Image src={`/api/articles/${encodeURIComponent(content._id)}/image`} alt={`Ảnh minh họa: ${content.title}`}
    width={width} height={height} unoptimized onError={() => setFailed(true)}
    className={`w-full rounded-lg border object-cover ${large ? "max-h-[520px]" : "h-16 w-20"}`} />;
}

function GroundingList({ result }: { result: ContentItem }) {
  const grounding = result.generationMetadata?.grounding ?? [];
  const sources = grounding.flatMap(row => row.sourceUrls);
  if (sources.length === 0) return <p className="text-xs text-muted-foreground">Backend không trả danh sách nguồn grounding cho bài này.</p>;
  return <section className="space-y-1 text-xs"><h3 className="font-medium">Nguồn tri thức đã dùng</h3><ul className="list-inside list-disc space-y-1">{sources.map((url, index) => <li key={`${url}-${index}`}><a href={url} target="_blank" rel="noreferrer" className="break-all underline">{url}</a></li>)}</ul>
    {grounding.some(row => row.similarity !== undefined) && <p className="text-muted-foreground">Điểm tương đồng RAG chỉ là tín hiệu truy xuất, không phải xác nhận y khoa.</p>}
  </section>;
}
