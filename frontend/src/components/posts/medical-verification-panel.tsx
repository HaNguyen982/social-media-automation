"use client";

import { FormEvent, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { contentsService } from "@/services/contents.service";
import type { ContentItem, MedicalVerificationInput } from "@/types/content";

export function MedicalVerificationPanel({
  post,
  onVerified,
}: {
  post: ContentItem;
  onVerified: (post: ContentItem) => void;
}) {
  const [key, setKey] = useState("");
  const [reviewer, setReviewer] = useState<string | null>(null);
  const [notes, setNotes] = useState("");
  const [references, setReferences] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function authenticate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const identity = await contentsService.authenticateMedicalReviewer(key);
      setReviewer(identity.reviewerId);
    } catch (failure: unknown) {
      setKey("");
      setError(failure instanceof Error ? failure.message : "Không thể xác thực quyền xác minh y khoa.");
    } finally {
      setBusy(false);
    }
  }

  async function recordVerification(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const submitter = (event.nativeEvent as SubmitEvent).submitter;
    const decision = submitter instanceof HTMLButtonElement ? submitter.value : null;
    const sources = references.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
    if (!reviewer || !post.contentRevision || (decision !== "APPROVED" && decision !== "REJECTED")) return;
    if (!notes.trim() || sources.length === 0 || sources.length > 10) {
      setError("Nhập ghi chú và từ 1 đến 10 URL nguồn.");
      return;
    }

    setBusy(true);
    setError(null);
    try {
      const input: MedicalVerificationInput = {
        contentRevision: post.contentRevision,
        decision,
        notes: notes.trim(),
        references: sources,
      };
      const updated = await contentsService.verifyMedicalContent(post._id, key, input);
      setKey("");
      setReviewer(null);
      setNotes("");
      setReferences("");
      onVerified(updated);
    } catch (failure: unknown) {
      setKey("");
      setReviewer(null);
      setError(failure instanceof Error ? failure.message : "Không thể lưu kết quả xác minh y khoa.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="space-y-3 rounded-md border border-border p-3">
      <h3 className="text-sm font-semibold">Xác minh y khoa</h3>
      {post.medicalVerification && (
        <p className="text-xs text-muted-foreground">
          Lần gần nhất {post.medicalVerification.decision === "APPROVED" ? "đạt" : "không đạt"}
          {post.medicalVerification.revision !== post.contentRevision ? " · phiên bản trước" : ""}
          {" · "}{new Date(post.medicalVerification.verifiedAt).toLocaleString("vi-VN")}
        </p>
      )}
      {reviewer ? (
        <form className="space-y-3" onSubmit={recordVerification}>
          <p className="text-xs text-muted-foreground">Người xác minh {reviewer}</p>
          <label className="block space-y-1 text-xs">
            <span>Ghi chú xác minh</span>
            <Textarea value={notes} onChange={(event) => setNotes(event.target.value)} required maxLength={2000} />
          </label>
          <label className="block space-y-1 text-xs">
            <span>Nguồn tham chiếu, mỗi dòng một URL</span>
            <Textarea value={references} onChange={(event) => setReferences(event.target.value)} required maxLength={20000} />
          </label>
          <div className="flex flex-wrap gap-2">
            <Button type="submit" size="sm" variant="outline" value="REJECTED" disabled={busy}>Không đạt</Button>
            <Button type="submit" size="sm" value="APPROVED" disabled={busy}>Xác nhận đạt</Button>
          </div>
        </form>
      ) : (
        <form className="space-y-2" onSubmit={authenticate}>
          <label className="block space-y-1 text-xs">
            <span>Khóa cá nhân của người xác minh</span>
            <Input type="password" autoComplete="off" minLength={32} maxLength={256} required
              value={key} onChange={(event) => setKey(event.target.value)} />
          </label>
          <Button type="submit" size="sm" variant="outline" disabled={busy}>Xác thực quyền xác minh</Button>
        </form>
      )}
      {error && <p role="alert" className="text-xs text-rose-600">{error}</p>}
    </section>
  );
}
