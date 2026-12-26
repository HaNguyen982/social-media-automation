# Muse AI — PoC tích hợp (Phase A)

## Mục tiêu và trạng thái

PoC kiểm tra mô hình Muse chủ động gọi API qua HTTPS tunnel: n8n tạo job và lưu vào MongoDB; Muse agent lấy job, gửi kết quả về Backend; media dùng storage volume. Không có API Muse, không gọi Meta Model API, không tự đăng nội dung. Đây là integration scaffold **mặc định tắt**, không phải xác nhận Muse Cloud thực sự có đủ khả năng HTTP, TTS, tạo hình hay render video. External test phải dùng Compose project và database/media volumes cô lập trong `compose.muse-poc-test.yaml`, không bật gateway profile ở production Compose.

Thành phần mới: `backend/src/muse-poc/`, `scripts/muse-poc-gateway.mjs`, workflow export `n8n_workflow/WF05-Muse-Content-Generation-POC.json`. Tính năng cần `MUSE_POC_ENABLED=true` mới nhận request. Module không được quyền duyệt y khoa hoặc chuyển nội dung sang publishing.

## Kiến trúc

```mermaid
flowchart LR
  N[n8n WF05 inactive export] -->|Internal API credential| B[NestJS Muse PoC API]
  B -->|create / status| DB[(MongoDB muse_poc_jobs)]
  M[Muse agent, external test only] -->|HTTPS polling| T[Temporary HTTPS tunnel]
  T --> G[Optional route allowlist gateway\n127.0.0.1:13001]
  G -->|POST claim/result/fail/upload only| B
  B -->|atomic claim, scoped token| DB
  B -->|signature checked, random filename| V[(Existing media_data volume)]
  B -->|internal authenticated media download| N
```

Gateway chỉ forward POST tới `/api/muse/jobs/claim` hoặc `/api/muse/jobs/{UUID}/{result|fail|upload}`; không forward route tạo job, route đọc Backend, UI, n8n hay MongoDB. Gateway map host ở loopback. Auth Bearer được chuyển nguyên vẹn đến guard của Backend, không được log.

## Luồng job

1. n8n hoặc service nội bộ tạo một job `ARTICLE`, `ARTICLE_WITH_IMAGE` hoặc `VIDEO`.
2. Muse dùng scoped Bearer token gọi `POST /api/muse/jobs/claim`. Claim là atomic và chuyển duy nhất một job từ `PENDING` sang `PROCESSING`.
3. Muse gửi kết quả với đúng `claimId`. JSON article dùng endpoint result; ảnh/video gửi multipart.
4. Job được đặt `COMPLETED` hoặc `FAILED`; không tự tạo Content, không duyệt, không lên lịch hoặc xuất bản.
5. Job còn `PROCESSING` sau timeout không được tự thu hồi. Cần điều tra thủ công trước khi tạo job thay thế.

## Cấu hình khi được operator cho phép thử bên ngoài

- `MUSE_POC_ENABLED=true` bật riêng các route Muse.
- `MUSE_AGENT_TOKEN_SHA256` là SHA-256 của token ngẫu nhiên đủ mạnh. Trong test harness, token gốc được giữ ở file riêng mode 0600 để operator nhập vào secure credential store nếu Muse hỗ trợ; không lưu token gốc ở Backend env, Git, command history hoặc log.
- Backend nội bộ tạo/đọc job bằng `INTERNAL_API_KEY` hiện có; không cấp key này cho Muse.
- Workflow WF05 chỉ khai báo loại xác thực `httpHeaderAuth`; export không mang credential ID hoặc value của runtime. Khi import vào n8n test, tạo credential test riêng cho header `x-api-key` và map cho hai HTTP Request node.
- Dùng upload tối đa 12 MiB cho ảnh, 100 MiB cho MP4. File được xác định bằng magic bytes, tên lưu do server sinh ngẫu nhiên, mode 0600; thư mục 0700.

Các biến PoC trong Compose được nối vào Backend nhưng giá trị mặc định vẫn `false`/rỗng. Không sửa `.env` runtime, không bật service hoặc tunnel trong Phase A.

## Giới hạn bảo mật và nội dung

- PoC không coi Muse là nguồn y khoa đáng tin, không xác minh claim/citation, không cấp medical verification và không tự chuyển kết quả sang Knowledge Base.
- Token là quyền duy nhất của Muse agent đối với claim/submit job; không cung cấp API nội bộ cho Muse.
- Gateway chỉ thu hẹp route; TLS do tunnel cung cấp. Tunnel URL tạm vẫn có thể bị người biết URL truy cập. Token vẫn bắt buộc.
- Body ảnh được giữ trong memory trong giới hạn upload và sau đó lưu vào media volume. Không gửi dữ liệu bệnh nhân hoặc thông tin định danh vào topic/prompt/context.
- File nhận được chưa được quét malware. Chỉ dùng dữ liệu tổng hợp trong PoC; không mở/tải file từ nguồn không tin cậy.
- Không có auto-reclaim PROCESSING, retry upload hoặc retry tác vụ ngoài. Đối soát thủ công giữ nguyên trạng thái và evidence.
- Bản n8n workflow chỉ là export inactive. Runtime n8n chưa được import/chạy.

## Rollback và cleanup

1. Tắt tunnel bằng `Ctrl-C` tại terminal khởi chạy tunnel.
2. Dừng riêng gateway nếu đã chạy: `docker compose -f infrastructure/compose.yaml --profile muse-poc stop muse-poc-gateway`.
3. Đặt `MUSE_POC_ENABLED=false`, xóa token hash khỏi secret store sau khi dừng, rồi triển khai cấu hình Backend theo quy trình hiện hành.
4. Giữ collection `muse_poc_jobs` và media làm evidence cho tới khi chủ dự án phê duyệt retention/cleanup. Không xóa volume, không xóa job tự động.

## Điều kiện chuyển sang production

External test phải chứng minh Muse Cloud có thể lên lịch agent, gọi outbound HTTPS, gửi Bearer an toàn, duy trì polling, tạo file phù hợp, tải multipart có kích thước giới hạn và xử lý kết quả timeout. Sau đó mới cân nhắc provider adapter và UI. Không suy luận Muse có API chính thức từ khả năng UI hoặc PoC này.
