"use client";

import { FormEvent, useEffect, useState } from "react";
import { mvpApi } from "@/lib/mvp-api";

type Article = { _id: string; title: string; publishingEligibility?: { eligible: boolean } };
type Video = {
  _id: string; title: string; state: "READY" | "RENDERING" | "FAILED" | "PUBLISHING" | "PUBLISHED" | "NEEDS_MANUAL_REVIEW"; revision?: string;
  lines?: string[]; scriptSource?: "OLLAMA" | "EXCERPT"; failureStage?: string; durationSeconds?: number;
  review?: { decision: string; reviewerId: string }; simulationStartedAt?: string; simulatedAt?: string;
  bufferPostId?: string; facebookPostId?: string; reconciliationNote?: string;
};
const field = "rounded border bg-background p-2 text-sm";
const states = { READY: "Render xong", RENDERING: "Đang render", FAILED: "Render lỗi", PUBLISHING: "Đang xuất bản",
  PUBLISHED: "Đã xuất bản", NEEDS_MANUAL_REVIEW: "Cần đối soát" };

export default function MediaPage() {
  const [videos, setVideos] = useState<Video[] | null>(null);
  const [articles, setArticles] = useState<Article[]>([]);
  const [contentId, setContentId] = useState("");
  const [reviewerKey, setReviewerKey] = useState("");
  const [reviewer, setReviewer] = useState("");
  const [reviewNotes, setReviewNotes] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  useEffect(() => {
    Promise.all([mvpApi<Video[]>("media"), mvpApi<Article[]>("contents")]).then(([rows, posts]) => {
      setVideos(rows);
      setArticles(posts.filter(article => article.publishingEligibility?.eligible));
    }).catch(error => setMessage(error.message));
  }, []);

  async function run(operation: () => Promise<string>, refresh = true) {
    setBusy(true);
    setMessage("");
    try {
      const result = await operation();
      if (refresh) setVideos(await mvpApi<Video[]>("media"));
      setMessage(result);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Không xử lý được yêu cầu.");
    } finally { setBusy(false); }
  }

  function render(event: FormEvent) {
    event.preventDefault();
    void run(async () => {
      const video = await mvpApi<Video>("media", "POST", { contentId });
      return video.state === "READY" ? "Video đã render và đang chờ duyệt." : "Render video thất bại. Xem giai đoạn lỗi ở bên dưới.";
    });
  }

  function review(video: Video, decision: "APPROVED" | "REJECTED") {
    void run(async () => {
      await mvpApi(`media/${video._id}/review`, "PATCH", { revision: video.revision, decision, notes: reviewNotes.trim() },
        { "x-medical-reviewer-key": reviewerKey });
      setReviewNotes("");
      return "Đã lưu kết quả duyệt phiên bản video.";
    });
  }

  return <main className="mx-auto max-w-5xl space-y-5 p-6">
    <h1 className="text-2xl font-semibold">Video và phụ đề</h1>
    <form className="flex flex-wrap gap-2" onSubmit={render}>
      <select className={field} aria-label="Bài nguồn đủ điều kiện" value={contentId} onChange={event => setContentId(event.target.value)} required>
        <option value="">Chọn bài nguồn đủ điều kiện</option>
        {articles.map(article => <option key={article._id} value={article._id}>{article.title}</option>)}
      </select>
      <button className={field} disabled={busy || !contentId}>{busy ? "Đang xử lý…" : "Render video"}</button>
    </form>
    <form className="flex flex-wrap gap-2" onSubmit={event => {
      event.preventDefault();
      if (reviewer) { setReviewer(""); setReviewerKey(""); return; }
      void run(async () => {
        const session = await mvpApi<{ reviewerId: string }>("contents/medical-reviewer/session", "POST", undefined, { "x-medical-reviewer-key": reviewerKey });
        setReviewer(session.reviewerId);
        return "Đã xác thực người duyệt video.";
      }, false);
    }}>
      {reviewer ? <p className="self-center text-sm">Người duyệt {reviewer}</p> : <input type="password" autoComplete="off" className={field} minLength={32} maxLength={256}
        aria-label="Khóa người xác minh" placeholder="Khóa người xác minh" required value={reviewerKey} onChange={event => setReviewerKey(event.target.value)} />}
      <button className={field} disabled={busy}>{reviewer ? "Đóng phiên duyệt" : "Mở quyền duyệt video"}</button>
    </form>
    {message && <p role="status">{message}</p>}
    {!videos && !message && <p>Đang tải danh sách video…</p>}
    {videos?.length === 0 && <p>Chưa có video.</p>}
    {videos?.map(video => <article key={video._id} className="space-y-3 rounded-lg border p-4">
      <h2 className="font-semibold">{video.title}</h2>
      <p className="text-sm text-muted-foreground">{states[video.state]}{video.failureStage ? ` · ${video.failureStage === "SCRIPT" ? "Tạo kịch bản" : "TTS/FFmpeg"}` : ""}
        {video.scriptSource ? ` · ${video.scriptSource === "OLLAMA" ? "Kịch bản từ Ollama" : "Kịch bản trích từ bài nguồn"}` : ""}</p>
      {video.state === "READY" && <>
        <video controls preload="metadata" className="max-h-[400px] rounded bg-slate-900" src={`/api/media/${video._id}/video`} />
        <div className="flex gap-3 text-sm">
          <a className="underline" href={`/api/media/${video._id}/video`} download="video.mp4">Tải MP4</a>
          <a className="underline" href={`/api/media/${video._id}/captions`} download="captions.srt">Tải SRT</a>
        </div>
        <p className="text-sm">{video.review ? (video.review.decision === "APPROVED" ? "Đã duyệt video" : "Video bị từ chối") : "Chờ duyệt phiên bản video"}</p>
        {reviewer && !video.review && <div className="flex flex-wrap gap-2">
          <input className={field} aria-label="Ghi chú duyệt video" value={reviewNotes} onChange={event => setReviewNotes(event.target.value)}
            maxLength={1000} placeholder="Ghi chú sau khi xem video" />
          <button className={field} disabled={busy || reviewNotes.trim().length < 5} onClick={() => review(video, "APPROVED")}>Duyệt phiên bản</button>
          <button className={field} disabled={busy || reviewNotes.trim().length < 5} onClick={() => review(video, "REJECTED")}>Từ chối</button>
        </div>}
        {video.simulatedAt && <p>Đã ghi log mô phỏng xuất bản video.</p>}
        {video.simulationStartedAt && !video.simulatedAt && <p>Cần đối chiếu log mô phỏng.</p>}
        {video.review?.decision === "APPROVED" && !video.simulationStartedAt && <button className={field} disabled={busy} onClick={() => {
          void run(async () => { await mvpApi(`media/${video._id}/simulate`, "POST"); return "Đã ghi log mô phỏng xuất bản video."; });
        }}>Mô phỏng xuất bản video</button>}
        {video.review?.decision === "APPROVED" && !video.simulationStartedAt && <button className={field} disabled={busy} onClick={() => {
          if (!window.confirm("Gửi video thật lên Buffer/Facebook? Chỉ tiếp tục nếu bài nguồn đủ điều kiện y khoa.")) return;
          void run(async () => {
            const result = await mvpApi<Video>(`media/${video._id}/publish`, "POST");
            return result.state === "PUBLISHED" ? "Buffer xác nhận video đã xuất bản." : "Yêu cầu đã gửi; kiểm tra trạng thái video.";
          });
        }}>Xuất bản video thật</button>}
      </>}
      {video.state === "PUBLISHING" && <p role="status">Đang gửi video; không gửi lại.</p>}
      {video.state === "NEEDS_MANUAL_REVIEW" && <p role="status">{video.reconciliationNote || "Kết quả chưa rõ. Cần đối soát trước khi thử lại."}</p>}
      {video.state === "PUBLISHED" && <p className="text-sm">Đã đăng · Buffer {video.bufferPostId} · Facebook {video.facebookPostId}</p>}
    </article>)}
  </main>;
}
