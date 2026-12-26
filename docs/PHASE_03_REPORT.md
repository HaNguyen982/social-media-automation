# Phase 03 — Content Review and Publishing

## Nguyên nhân và chính sách

Biên bản Phase 00 ghi nhận bài `APPROVED / HUMAN_APPROVED` có AI `NEEDS_REVIEW`. Nút đăng bị ẩn vì UI, Backend và WF03 từng dựa vào kết quả AI với các điều kiện khác nhau. Duyệt biên tập thực hiện đúng transition nhưng UI diễn giải sai là sẵn sàng đăng. Đây là trạng thái bài do người dùng cung cấp. Phase 03 xử lý trên source và fixture.

| Điều kiện | Kết quả Backend |
| --- | --- |
| Chưa duyệt biên tập, đã bị từ chối, đang xuất bản, đã có thông tin đăng hoặc cần đối soát | Chặn và trả mã/lý do cụ thể |
| AI APPROVED hoặc NEEDS_REVIEW và chưa có xác minh hợp lệ cho phiên bản hiện tại | Chặn, chờ xác minh y khoa |
| AI REJECTED hoặc thiếu kết quả AI hợp lệ | Chặn, giữ đánh giá gốc |
| Xác minh gần nhất bị từ chối hoặc fingerprint cũ | Chặn, hiển thị lý do tương ứng |
| Duyệt biên tập và xác minh đạt cho đúng fingerprint, các điều kiện còn lại hợp lệ | Có thể claim |

SHA-256 được tính từ tiêu đề, chủ đề, thân bài và danh sách nguồn theo thứ tự. Thay đổi nội dung đang đọc làm fingerprint thay đổi. Dữ liệu legacy vẫn đọc được và không được tự cấp xác minh. Các quyết định xác minh được lưu nối tiếp, với danh tính do server cấu hình, ghi chú, nguồn, giờ server và fingerprint. Backend chỉ cung cấp tóm tắt quyết định, thời điểm và fingerprint qua API đọc hiện hữu.

## Thay đổi theo thành phần

- **Backend** — [ContentsService](../backend/src/contents/contents.service.ts) dùng một [policy](../backend/src/contents/publishing-eligibility.ts) để trả `publishingEligibility` và kiểm tra trước claim. Transition approve/reject, ghi xác minh và claim đều cập nhật có so khớp snapshot nguyên tử. Claim sinh `publishingAttemptId`. Callback và đánh dấu đối soát dùng ID đó để tác động đúng lần đăng. Các callback không có ID chỉ tương thích với claim legacy đã tồn tại. [Schema](../backend/src/contents/schemas/content.schema.ts) · [DTO](../backend/src/contents/dto/create-content.dto.ts)
- **Quyền** — `POST /api/contents/medical-reviewer/session` và `PATCH /api/contents/:id/medical-verification` cần internal key và header credential của reviewer do Backend ánh xạ sang `MEDICAL_REVIEWER_ID`. Next proxy yêu cầu phiên admin và kiểm tra Origin khi dùng cookie. DTO xác minh nhận `contentRevision`, `decision`, `notes` và `references`. Không nhận reviewer ID từ body. `POST /api/publishing-logs` yêu cầu internal key. [Reviewer guard](../backend/src/auth/medical-reviewer.guard.ts) · [ContentsController](../backend/src/contents/contents.controller.ts) · [PublishingLogsController](../backend/src/publishing-logs/publishing-logs.controller.ts)
- **Frontend** — [Posts Manager](../frontend/src/components/posts/posts-manager.tsx) hiện lý do do Backend trả về và chỉ mở nút publish khi API báo đủ điều kiện. [Panel](../frontend/src/components/posts/medical-verification-panel.tsx) mở nút ghi quyết định sau xác thực reviewer. Khóa chỉ giữ trong bộ nhớ của panel và bị xóa khi lưu hoặc đóng chi tiết. Route [WF03 trigger](../frontend/src/app/api/workflows/wf03/publish/route.ts) kiểm tra eligibility/revision trước khi gửi webhook, trả trạng thái tiếp nhận. Mock không gọi xác minh hoặc đăng thật.
- **n8n exports** — [WF01](../n8n_workflow/WF01-CreateAutomatic.json) giữ kết quả gốc và chuyển bài vào duyệt. [WF02](../n8n_workflow/WF02-Human-Review.json) là duyệt biên tập, bật Basic Auth trong export và cần gắn credential trên instance đích. [WF03 Dynamic](../n8n_workflow/WF03-Dynamic-Fanpage-Publishing.json) mặc định SIMULATION, đọc eligibility và fingerprint từ Backend, gửi lên Buffer bằng nội dung trả về từ claim khi chạy LIVE. SIMULATION chỉ ghi nhật ký. Sau lỗi callback, WF03 đọc lại và chỉ công nhận kết quả đã lưu khi ID khớp. Nếu đọc lại chưa xác nhận hoặc lỗi, workflow đánh dấu cần đối soát, giữ khóa và không gửi lại provider. Nếu cả Backend lẫn callback đối soát không truy cập được, claim vẫn PUBLISHING/PENDING để người vận hành đối soát.

## Triển khai an toàn sau khi có phê duyệt riêng

Các bước dưới đây chưa được thực hiện trong Phase 03. Giữ MongoDB và n8n volume hiện có. Xử lý các phiên đang PUBLISHING/PENDING bằng đối soát trước khi đổi workflow. Lấy bản sao lưu MongoDB/n8n theo quy trình hiện có và lưu riêng encryption key. Không export credential giải mã. Tạm ngừng luồng đăng trong cửa sổ triển khai khi đã được duyệt.

1. Xác nhận người phụ trách chỉ định reviewer đủ chuyên môn. Phát một credential cá nhân ngẫu nhiên, tối thiểu 32 ký tự, qua kênh riêng. Lưu username/ID định danh được phê duyệt ở `MEDICAL_REVIEWER_ID` và **SHA-256 hex của credential** ở `MEDICAL_REVIEWER_KEY_SHA256` cho Backend. Giữ riêng credential gốc và nhập qua HTTPS hoặc loopback. Hai giá trị chỉ truyền qua cấu hình server khi được phê duyệt. Khi chưa chỉ định, endpoint trả 503 và tất cả bài thiếu xác minh hợp lệ vẫn bị chặn.
2. Chọn file env đang sử dụng và tạo Compose override riêng ở vị trí được phê duyệt. Dùng tên biến dưới đây để truyền vào container Backend. Giữ secrets hiện hữu, project name và volume mapping.

   ```yaml
   services:
     backend:
       environment:
         MEDICAL_REVIEWER_ID: ${MEDICAL_REVIEWER_ID:-}
         MEDICAL_REVIEWER_KEY_SHA256: ${MEDICAL_REVIEWER_KEY_SHA256:-}
   ```

3. Sau khi được phép rebuild/recreate riêng, từ root repository chạy các lệnh với `COMPOSE_ENV_FILE` và `PHASE03_OVERRIDE_FILE` đã trỏ đúng file.

   ```bash
   docker compose --env-file "$COMPOSE_ENV_FILE" -f infrastructure/compose.yaml -f "$PHASE03_OVERRIDE_FILE" build backend frontend
   docker compose --env-file "$COMPOSE_ENV_FILE" -f infrastructure/compose.yaml -f "$PHASE03_OVERRIDE_FILE" up -d --no-deps backend frontend
   docker compose --env-file "$COMPOSE_ENV_FILE" -f infrastructure/compose.yaml -f "$PHASE03_OVERRIDE_FILE" ps
   curl --fail --silent --output /dev/null http://127.0.0.1:13000/api/backend/health
   curl --fail --silent --output /dev/null http://127.0.0.1:15678/healthz/readiness
   ```

4. So sánh từng export với workflow runtime đã lọc. Trước tiên dùng instance n8n thử riêng. Import dưới dạng draft mới hoặc áp dụng thay đổi node vào bản sao. Kiểm tra n8n đang dùng đúng DNS `http://backend:3000/api`. Giữ Ollama qua `http://host.docker.internal:11434`. Gắn lại Header Auth ở webhook WF01 và WF03. Các node ghi Backend dùng Header Auth với tên header `x-api-key`. Gắn HTTP Basic Auth riêng cho form WF02. Giữ đường webhook và workflow runtime hiện hữu cho đến lúc cutover được phép. [n8n Form Trigger authentication](https://docs.n8n.io/integrations/builtin/core-nodes/n8n-nodes-base.formtrigger/#authentication)
5. Trong bản sao thử WF03, giữ `Prepare Publishing Request.publishingMode = SIMULATION` và kiểm tra log `SIMULATED / SIMULATION`, bài giữ nguyên ID và thời điểm đăng. Để thử nhánh LIVE an toàn, dùng **bản sao cô lập khác**, thay URL node `Publish via Buffer` bằng HTTP stub nội bộ và tháo credential Buffer thật trước khi chọn `LIVE`. Dùng cùng quy trình cho callback fail trước khi ghi và mất phản hồi sau khi ghi. Hai webhook phải dùng target thử có tên riêng, không trùng production.
6. Sau duyệt cutover, áp dụng diff workflow vào các bản draft đúng đích, phục hồi mapping bằng credential đang quản lý trong n8n, kiểm tra mode SIMULATION và webhook Header Auth, sau đó mới publish/activate bản runtime được duyệt. Giữ đúng path `wf03-publish-content` và chỉ một bản hoạt động cho path đó. Giữ hai prototype WF03 Automatic inactive. Kiểm tra từ UI với fixture được phép. Thay `bufferChannelId` và chuyển sang LIVE là quyết định riêng cho Fanpage thử, sau khi kiểm tra provider và được cấp phép đăng thật.
7. Đối soát sự cố bằng trạng thái nội dung, execution n8n, Buffer và Fanpage. Chỉ xác nhận một lần đã đăng khi có chứng cứ ID/URL đúng attempt. Khi chưa rõ, giữ PUBLISHING và không reset claim hoặc chạy lại từ node gửi provider. Nếu phải rollback source, giữ xuất bản LIVE đóng cho tới khi chính sách xác minh mới hoạt động lại. Giữ nguyên dữ liệu và dấu vết đã ghi.

## Kiểm thử và trạng thái tiếp nhận

| Ca | Kết quả thực tế |
| --- | --- |
| T03-01–T03-12, T03-14 | PASS với MongoDB 7.0.28 riêng và provider stub. 21 test trong 4 Jest suite, bao gồm các case phụ và smoke test cũ. |
| T03-13 | PASS. Node render test xác nhận lý do từ Backend trong component dùng ở list/chi tiết. Next tạm cũng trả 409 đúng lý do và không tới webhook khi bị chặn. |
| T03-15 | PASS. Backend `npm run build`, Frontend `npm run build` trong bản sao riêng. |

Lệnh và kết quả ở [PROGRESS.md](../PROGRESS.md). Ma trận nằm ở [TEST_PLAN.md](../TEST_PLAN.md). Bộ fixture MongoDB dùng dbpath và Unix socket ngẫu nhiên dưới `/tmp`. Bộ kiểm thử đọc graph export và chuyển HTTP provider sang stub. Lượt Jest đầu phát hiện fixture mô phỏng sai hàm timestamp n8n. Đã sửa và chạy lại thành công. Legacy E2E scaffold chưa chạy vì dùng AppModule với cấu hình MongoDB môi trường.

## Git và trạng thái

Giữ hai thay đổi Frontend và năm tệp Docker/Compose có trước audit, đã đối chiếu checksum. Diff Phase 03 gồm Backend Contents/Auth/PublishingLogs, Frontend Posts và API proxy, ba workflow export, test và tài liệu. Chưa commit hoặc push.

Source và kiểm thử cô lập đã hoàn tất. Docker deployment, xác nhận workflow runtime, xác minh y khoa bởi reviewer thật và đăng Facebook thật là các mốc riêng, chưa thực hiện. Cần quyền và danh tính được xác nhận để nghiệm thu. Chờ phê duyệt trước Phase 04.

**PHASE 03 — READY FOR REVIEW**
