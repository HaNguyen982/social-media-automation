# Hợp đồng API Muse PoC

Prefix: `/api/muse`. Tất cả endpoint trả lỗi JSON NestJS; không trả token. Các route PoC bị chặn khi `MUSE_POC_ENABLED` khác `true`.

## Xác thực

- Backend/n8n: `x-api-key: <INTERNAL_API_KEY>` cho tạo job, đọc trạng thái và tải media.
- Muse agent: `Authorization: Bearer <MUSE_AGENT_TOKEN>` cho claim/result/fail/upload. Backend chỉ giữ `MUSE_AGENT_TOKEN_SHA256`; so sánh timing-safe.
- Hai credential có phạm vi riêng. Không dùng nội dung HTTP request để đặt danh tính reviewer.

## Tạo job — service nội bộ

`POST /api/muse/jobs` — yêu cầu `x-api-key`.

```json
{
  "type": "ARTICLE",
  "topic": "Chủ đề tổng hợp không nhạy cảm",
  "prompt": "Tạo nội dung giáo dục, không chẩn đoán hay hướng dẫn điều trị.",
  "knowledgeContext": ["Chỉ dùng fixture/sources đã duyệt"]
}
```

`type`: `ARTICLE | ARTICLE_WITH_IMAGE | VIDEO`; `knowledgeContext` tùy chọn, tối đa 5 mục, mỗi mục tối đa 2.000 ký tự. Topic tối đa 200, prompt tối đa 8.000 ký tự. Output được xác định server-side: `JSON_ARTICLE`, `JSON_ARTICLE_AND_IMAGE`, `MP4_VIDEO`.

Response 201 gồm `jobId`, `type`, `topic`, `prompt`, `expectedOutput`, `status=PENDING`, timestamps do MongoDB sinh. Ví dụ:

```json
{"jobId":"<uuid>","type":"ARTICLE","expectedOutput":"JSON_ARTICLE","status":"PENDING"}
```

## Claim atomic — Muse agent

`POST /api/muse/jobs/claim` — Bearer token; body tùy chọn `{"type":"VIDEO"}`.

- 201 `{"job":{...,"status":"PROCESSING","claimId":"<uuid>","processingAt":"..."}}`
- Queue rỗng: 201 `{"job":null}`.
- Claim chỉ cập nhật một document đang `PENDING`; không reclaim `PROCESSING`.

## Hoàn thành bài JSON — Muse agent

`POST /api/muse/jobs/{jobId}/result`:

```json
{"claimId":"<claim UUID>","result":{"title":"Tiêu đề tổng hợp","body":"Nội dung fixture..."}}
```

Chỉ `ARTICLE` nhận JSON result. Cần `title` và `body` dạng string. Thành công 201, trạng thái `COMPLETED`. Claim sai/đã gửi lại trả 409; dữ liệu sai trả 400.

## Tải ảnh hoặc video — Muse agent

`POST /api/muse/jobs/{jobId}/upload` dạng `multipart/form-data`:

- `claimId`: UUID claim.
- `result`: JSON string; `ARTICLE_WITH_IMAGE` cần `title`, `body`; `VIDEO` cần `title`.
- `file`: ảnh PNG/JPEG/WebP tối đa 12 MiB cho `ARTICLE_WITH_IMAGE`, hoặc MP4 tối đa 100 MiB cho `VIDEO`.

Server kiểm tra magic bytes, bỏ qua tên file do client gửi, tạo tên ngẫu nhiên. Lưu ý kiểm tra MP4 hiện chỉ nhận diện chữ ký `ftyp`, chưa chứng minh file giải mã được; Phase B bắt buộc chạy ffprobe và decode thực tế. Upload invalid trả 400; claim không còn hợp lệ trả 409. Media nằm ở `<MEDIA_ROOT>/muse-poc/<jobId>/<random>.<ext>`; response chỉ đưa filename/mime/size.

## Ghi nhận thất bại — Muse agent

`POST /api/muse/jobs/{jobId}/fail`:

```json
{"claimId":"<claim UUID>","code":"GENERATION_FAILED","message":"Lỗi tổng hợp fixture"}
```

Chỉ claim hiện hành được chuyển `FAILED`. Một số dạng token/secret trong message được redacted; agent vẫn phải tránh gửi credential trong message.

## Đọc trạng thái/media — service nội bộ

- `GET /api/muse/jobs/{jobId}` — `x-api-key`; trạng thái và result.
- `GET /api/muse/jobs/{jobId}/media` — `x-api-key`; stream binary cho job hoàn tất có media.
- Job không tồn tại trả 404. Không có endpoint xóa, retry, publish hoặc đổi status.

## Lỗi và giới hạn

401 sai/thiếu auth hoặc PoC tắt; 400 DTO/file sai; 404 job/media không tồn tại; 409 claim stale/duplicate; 413 upload vượt giới hạn; 500 chỉ thông báo cấu hình auth chưa thiết lập. Không ghi auth header vào log. File multipart có giới hạn 100 MiB tại parser; service áp giới hạn thấp hơn cho ảnh.
