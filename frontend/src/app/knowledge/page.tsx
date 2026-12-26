"use client";

import { FormEvent, useEffect, useState } from "react";
import { mvpApi } from "@/lib/mvp-api";

type Entry = {
  title: string; summary: string; kind: string; tradition: string;
  sources: { title: string; url: string }[];
};
type Record = Entry & { _id: string; revision: string; sourcesVerifiedAt?: string; indexStatus?: { state: "UNVERIFIED" | "NOT_INDEXED" | "STALE" | "INDEXED"; model?: string; dimensions?: number; indexedAt?: string } };
const initial: Entry = { title: "", summary: "", kind: "DISEASE", tradition: "WESTERN", sources: [{ title: "", url: "" }] };
const field = "rounded border bg-background p-2 text-sm";

export default function KnowledgePage() {
  const [rows, setRows] = useState<Record[] | null>(null);
  const [query, setQuery] = useState("");
  const [kind, setKind] = useState("");
  const [tradition, setTradition] = useState("");
  const [form, setForm] = useState<Entry>(initial);
  const [editing, setEditing] = useState<string>();
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    mvpApi<Record[]>("knowledge").then(setRows).catch(error => setMessage(error.message));
  }, []);

  async function perform(operation: () => Promise<unknown>, success = "") {
    setBusy(true);
    setMessage("");
    try {
      await operation();
      const params = new URLSearchParams({ q: query, kind, tradition });
      setRows(await mvpApi<Record[]>(`knowledge?${params}`));
      setMessage(success);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Không xử lý được yêu cầu.");
    } finally { setBusy(false); }
  }

  function save(event: FormEvent) {
    event.preventDefault();
    void perform(async () => {
      await mvpApi(editing ? `knowledge/${editing}` : "knowledge", editing ? "PATCH" : "POST", form);
      setForm(initial);
      setEditing(undefined);
    }, "Đã lưu mục tri thức. Cần đối chiếu nguồn cho phiên bản mới.");
  }

  return <main className="mx-auto max-w-5xl space-y-6 p-6">
    <h1 className="text-2xl font-semibold">Kho tri thức sức khỏe</h1>
    <form className="flex flex-wrap gap-2" onSubmit={event => { event.preventDefault(); void perform(async () => {}); }}>
      <input className={field} aria-label="Từ khóa" value={query} onChange={event => setQuery(event.target.value)} placeholder="Tìm tiêu đề hoặc tóm tắt" />
      <select className={field} aria-label="Lọc loại mục" value={kind} onChange={event => setKind(event.target.value)}>
        <option value="">Mọi loại</option><option value="DISEASE">Bệnh</option><option value="REMEDY">Biện pháp chăm sóc</option>
      </select>
      <select className={field} aria-label="Lọc nhóm y học" value={tradition} onChange={event => setTradition(event.target.value)}>
        <option value="">Mọi nhóm</option><option value="EASTERN">Đông y</option><option value="WESTERN">Tây y</option>
      </select>
      <button className={field} disabled={busy}>Tìm</button>
    </form>
    <form className="grid gap-2 rounded-lg border p-4" onSubmit={save}>
      <h2 className="font-semibold">{editing ? "Chỉnh sửa mục" : "Thêm mục tri thức"}</h2>
      <input className={field} aria-label="Tiêu đề" placeholder="Tiêu đề" required maxLength={150} value={form.title} onChange={event => setForm({ ...form, title: event.target.value })} />
      <textarea className={field} aria-label="Tóm tắt" placeholder="Tóm tắt theo nguồn" required maxLength={1500} value={form.summary} onChange={event => setForm({ ...form, summary: event.target.value })} />
      <div className="flex gap-2">
        <select className={field} aria-label="Loại" value={form.kind} onChange={event => setForm({ ...form, kind: event.target.value })}>
          <option value="DISEASE">Bệnh</option><option value="REMEDY">Biện pháp chăm sóc</option>
        </select>
        <select className={field} aria-label="Hệ y học" value={form.tradition} onChange={event => setForm({ ...form, tradition: event.target.value })}>
          <option value="WESTERN">Tây y</option><option value="EASTERN">Đông y</option>
        </select>
      </div>
      {form.sources.map((source, index) => <div className="flex flex-wrap gap-2" key={index}>
        <input className={field} aria-label={`Tên nguồn ${index + 1}`} placeholder="Tên nguồn" required maxLength={180} value={source.title}
          onChange={event => setForm({ ...form, sources: form.sources.map((item, i) => i === index ? { ...item, title: event.target.value } : item) })} />
        <input className={`${field} flex-1`} aria-label={`URL nguồn ${index + 1}`} placeholder="https://…" type="url" required maxLength={600} value={source.url}
          onChange={event => setForm({ ...form, sources: form.sources.map((item, i) => i === index ? { ...item, url: event.target.value } : item) })} />
        {form.sources.length > 1 && <button className={field} type="button" onClick={() => setForm({ ...form, sources: form.sources.filter((_, i) => i !== index) })}>Bỏ nguồn</button>}
      </div>)}
      <div className="flex flex-wrap gap-2">
        {form.sources.length < 5 && <button className={field} type="button" onClick={() => setForm({ ...form, sources: [...form.sources, { title: "", url: "" }] })}>Thêm nguồn</button>}
        <button className={field} disabled={busy}>Lưu mục</button>
        {editing && <button className={field} type="button" onClick={() => { setEditing(undefined); setForm(initial); }}>Hủy sửa</button>}
      </div>
    </form>
    {message && <p role="status">{message}</p>}
    {rows === null && !message && <p>Đang tải tri thức…</p>}
    {rows?.length === 0 && <p>Chưa có mục khớp từ khóa.</p>}
    {rows?.map(row => <article key={row._id} className="space-y-2 rounded-lg border p-4">
      <h2 className="font-semibold">{row.title}</h2>
      <p className="text-sm text-muted-foreground">{row.kind === "DISEASE" ? "Bệnh" : "Biện pháp chăm sóc"} · {row.tradition === "EASTERN" ? "Đông y" : "Tây y"} · {row.sourcesVerifiedAt ? "Đã đối chiếu nguồn" : "Chờ đối chiếu nguồn"}</p>
      <p className="text-sm">{row.summary}</p>
      <ul className="text-sm">{row.sources.map(source => <li key={source.url}><a className="underline" href={source.url} target="_blank" rel="noreferrer">{source.title}</a></li>)}</ul>
      <p className="text-xs text-muted-foreground">RAG: {row.indexStatus?.state === "INDEXED" ? `Đã lập chỉ mục · ${row.indexStatus.model} · ${row.indexStatus.dimensions} chiều` : row.indexStatus?.state === "STALE" ? `Chỉ mục cũ · ${row.indexStatus.model} · ${row.indexStatus.dimensions} chiều` : row.indexStatus?.state === "UNVERIFIED" ? "Cần đối chiếu nguồn trước khi lập chỉ mục" : "Chưa lập chỉ mục"}{row.indexStatus?.indexedAt ? ` · ${new Date(row.indexStatus.indexedAt).toLocaleString("vi-VN")}` : ""}</p>
      <div className="flex flex-wrap gap-2">
        <button className={field} disabled={busy} onClick={() => {
          const { title, summary, kind, tradition, sources } = row;
          setForm({ title, summary, kind, tradition, sources }); setEditing(row._id);
        }}>Sửa</button>
        {!row.sourcesVerifiedAt && <button className={field} disabled={busy} onClick={() => {
          if (window.confirm("Bạn đã mở nguồn và đối chiếu nội dung của mục này?")) {
            void perform(() => mvpApi(`knowledge/${row._id}/verify-sources`, "PATCH", { revision: row.revision }), "Đã ghi nhận đối chiếu nguồn.");
          }
        }}>Xác nhận đã đối chiếu</button>}
        {row.sourcesVerifiedAt && row.indexStatus?.state !== "INDEXED" && <button className={field} disabled={busy} onClick={() => {
          void perform(() => mvpApi(`knowledge/${row._id}/index`, "POST"), "Đã lập chỉ mục cho phiên bản tri thức hiện tại.");
        }}>{row.indexStatus?.state === "STALE" ? "Lập lại chỉ mục" : "Lập chỉ mục embedding"}</button>}
        <button className={field} disabled={busy} onClick={() => {
          if (window.confirm("Xóa mục khỏi kho tri thức?")) void perform(() => mvpApi(`knowledge/${row._id}`, "DELETE"), "Đã xóa mục.");
        }}>Xóa</button>
      </div>
    </article>)}
  </main>;
}
