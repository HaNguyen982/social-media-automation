"use client";

import { useEffect, useState, type FormEvent } from "react";
import { mvpApi } from "@/lib/mvp-api";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import type { ContentItem } from "@/types/content";

interface Job {
  _id: string;
  kind: "GENERATE" | "PUBLISH";
  runAt: string;
  status: string;
  topic?: string;
  contentId?: string;
  note?: string;
}

const labels: Record<string, string> = {
  PENDING: "Đang chờ", RUNNING: "Đang xử lý", CANCELLED: "Đã hủy", BLOCKED: "Bị chặn",
  DISPATCHED: "WF01 đã nhận", SIMULATED: "Đã mô phỏng", UNCERTAIN: "Cần đối soát",
};

export default function SchedulingPanel() {
  const [kind, setKind] = useState<Job["kind"]>("GENERATE");
  const [runAt, setRunAt] = useState("");
  const [topic, setTopic] = useState("");
  const [contentId, setContentId] = useState("");
  const [jobs, setJobs] = useState<Job[]>([]);
  const [posts, setPosts] = useState<ContentItem[]>([]);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);

  async function reload() {
    try {
      const [plans, contents] = await Promise.all([mvpApi<Job[]>("schedules"), mvpApi<ContentItem[]>("contents")]);
      setJobs(plans);
      setPosts(contents);
    } catch (cause) {
      setError((cause as Error).message);
    } finally { setLoading(false); }
  }

  useEffect(() => {
    const timer = window.setTimeout(() => void reload(), 0);
    return () => window.clearTimeout(timer);
  }, []);

  async function action(path: string, method: string, body?: unknown) {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await mvpApi(path, method, body);
      setNotice(method === "DELETE" ? "Đã hủy lịch." : "Đã lưu lịch.");
      await reload();
    } catch (cause) {
      setError((cause as Error).message);
    } finally { setBusy(false); }
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    void action("schedules", "POST", {
      kind, runAt: `${runAt}:00+07:00`, ...(kind === "GENERATE" ? { topic } : { contentId }),
    });
  }

  return (
    <div className="space-y-6">
      <h1 className="text-xl font-bold">Lịch nội dung</h1>
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      {notice && <p role="status" className="text-sm text-emerald-700">{notice}</p>}
      <Card>
        <CardHeader><CardTitle>Đặt lịch</CardTitle></CardHeader>
        <CardContent>
          <form onSubmit={submit} className="grid max-w-xl gap-3 text-sm">
            <label className="grid gap-1">Tác vụ
              <select className="rounded border bg-background p-2" value={kind} onChange={e => setKind(e.target.value as Job["kind"])}>
                <option value="GENERATE">Tạo bản nháp với WF01</option>
                <option value="PUBLISH">Mô phỏng xuất bản bài đã xác minh</option>
              </select>
            </label>
            {kind === "GENERATE" ? (
              <label className="grid gap-1">Chủ đề<Input required maxLength={100} value={topic} onChange={e => setTopic(e.target.value)} /></label>
            ) : (
              <label className="grid gap-1">Bài viết
                <select required value={contentId} onChange={e => setContentId(e.target.value)} className="rounded border bg-background p-2">
                  <option value="">Chọn bài viết</option>
                  {posts.map(post => <option key={post._id} value={post._id}>{post.title}</option>)}
                </select>
              </label>
            )}
            <label className="grid gap-1">Thời điểm Việt Nam (UTC+7)
              <Input required type="datetime-local" value={runAt} onChange={e => setRunAt(e.target.value)} />
            </label>
            <Button type="submit" disabled={busy}>Lưu lịch</Button>
          </form>
        </CardContent>
      </Card>
      <Card>
        <CardHeader className="flex-row flex-wrap items-center justify-between gap-2">
          <CardTitle>Lịch đã lưu</CardTitle>
          <Button variant="outline" onClick={() => void reload()} disabled={loading}>Làm mới</Button>
        </CardHeader>
        <CardContent className="space-y-2 text-sm">
          {loading ? <p>Đang tải…</p> : jobs.length === 0 ? <p>Chưa có lịch.</p> : jobs.map(job => (
            <article key={job._id} className="flex flex-wrap justify-between gap-2 rounded-md border p-3">
              <div>
                <p className="font-medium">{job.topic ?? posts.find(p => p._id === job.contentId)?.title ?? job.contentId}</p>
                <p>{new Date(job.runAt).toLocaleString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" })} · {labels[job.status] ?? job.status}</p>
                {job.note && <p className="text-muted-foreground">{job.note}</p>}
              </div>
              {job.status === "PENDING" && <Button variant="outline" size="sm" disabled={busy} onClick={() => void action(`schedules/${job._id}`, "DELETE")}>Hủy lịch</Button>}
            </article>
          ))}
        </CardContent>
      </Card>
    </div>
  );
}
