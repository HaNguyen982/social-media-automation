# Phase 09 — Nghiệm thu tích hợp và demo MVP

Tài liệu này phân biệt bằng chứng fixture, runtime được người vận hành xác nhận và các cổng chưa đạt. Một PASS trong fixture không được suy rộng thành runtime hoặc publish thật.

## Bảng acceptance

| Hạng mục | Kết quả hiện tại | Phạm vi bằng chứng / blocker |
|---|---|---|
| Backend API, eligibility, claim, lịch, knowledge, media | PASS trong fixture | Jest với MongoDB tạm và provider stub; phiên gần nhất 29 PASS, 1 SKIP. Nest build PASS; oxlint exit 0, có 3 warning fixture/comparator. |
| Frontend build và giao diện nghiệp vụ | PASS trong fixture | Next production build tạm; ESLint và TypeScript PASS; HTTP proxy smoke và Chrome kiểm tra Calendar lưu/reload cùng lọc Knowledge PASS. |
| WF01 tạo nội dung | PASS trong fixture cơ bản | n8n cô lập, Ollama HTTP stub, Backend/MongoDB tạm; nội dung vào hàng chờ và AI `NEEDS_REVIEW`. Delta Knowledge Phase 05 trên engine chưa được xác minh lại. |
| WF02 form review | BLOCKED | GET `formWaitingUrl` tại `scripts/test_mvp_n8n.py:249` không trả response trước timeout HTTP 15 giây của helper. Approval/rejection E2E chưa xác minh. Đã tạm dừng điều tra theo chỉ thị. |
| WF03 SIMULATION | PASS trong engine cô lập | Request yêu cầu LIVE vẫn tạo một log SIMULATED; không có claim/provider/published callback; content fixture không chuyển published. Runtime draft đã xác nhận trước đây NOT_APPLIED, candidate sửa chưa được PUT. |
| WF04 scheduled tick | NOT VERIFIED | Jest xác minh API tick, idempotency và webhook stub; chưa xác minh n8n tick trong engine/runtime. |
| Video | PASS trong fixture | FFmpeg/eSpeak tạo MP4 và SRT; lưu metadata, review revision và simulation log. Chưa xác minh deploy volume, asset hosting hay publish video qua provider. |
| Reviewer y khoa production | BLOCKED | Chưa có định danh và quyền đủ chuyên môn được provision. Không tạo xác minh giả. |
| Docker deployment | NOT RUN | Không build image hoặc recreate container trong checkpoint này. |
| VPS/HTTPS | BLOCKED | Chưa có bằng chứng quyền truy cập, domain, TLS và tài nguyên môi trường đích. |
| Facebook/Buffer live | NOT RUN | Không gọi provider thật; cần cửa sổ và phê duyệt cụ thể cùng reviewer/fixture hợp lệ. |

## Regression test đã chạy ở checkpoint gần nhất

- `cd backend && PHASE03_TEST_MONGOD=/tmp/social-media-phase03-mongo.Bp50M4/mongod PHASE06_TEST_TTS=/tmp/sma-media-tools.NWYMcQ/usr/bin/espeak-ng PHASE06_TEST_FFMPEG=/tmp/sma-media-tools.NWYMcQ/package/ffmpeg PHASE08_TEST_DBTOOLS=/tmp/sma-dbtools.5fEZZf/bin npm test -- --runInBand` — 4 suite, 29 PASS, 1 SKIP. Skip là T031-01 do lệnh không đặt `PHASE031_TEST_WF03_FIXTURE`; riêng engine WF03 được chạy dưới đây.
- `cd backend && npm run build && npm run lint` — build PASS, lint exit 0; 3 warnings hiện hữu trong test fixture và sort comparator.
- `cd frontend && npm run lint && npx tsc --noEmit` — PASS.
- Next production build tại bản sao trong `/tmp` và smoke qua loopback fixtures — PASS.
- Chrome browser fixture — PASS Calendar create/reload và Knowledge filters.
- WF02 E2E — BLOCKED ở dòng 249; không lặp lại trong checkpoint này.
- WF03 engine fixture — PASS: một log SIMULATED, không có claim/publish/provider; bản SQLite restore có encrypted fixture credential kiểm tra integrity và chạy mô phỏng.

## Demo an toàn

1. Dùng backend/MongoDB riêng hoặc dữ liệu demo đã được người vận hành chuẩn bị; không dùng hồ sơ sức khỏe cá nhân.
2. Tạo bài từ Generator; xác nhận AI assessment riêng, bài ở trạng thái chờ duyệt và provenance lấy từ knowledge đã đối chiếu.
3. Dùng Posts để duyệt biên tập. Nội dung có medical `NEEDS_REVIEW` vẫn phải hiện blocker y khoa.
4. Nếu chưa có reviewer đủ thẩm quyền, dừng ở bước đó. Không giả lập medical verification trên runtime thật.
5. Tạo lịch trong Calendar và xác nhận tồn tại sau reload. Tick WF04 chỉ chạy trên fixture/provider stub cho đến khi được nghiệm thu.
6. Tạo video từ nội dung đủ điều kiện trong fixture, kiểm tra MP4/SRT; duyệt revision video fixture và chọn SIMULATION. Xác nhận chỉ có log mô phỏng.
7. Kiểm tra Logs/đối soát và phân biệt SIMULATED, PENDING_RECONCILIATION, PUBLISHED.

## Cổng còn mở trước nghiệm thu cuối

- Điều tra WF02 form timeout với trace HTTP đã lọc; xác minh approve và reject mà không bỏ auth hoặc gate người duyệt.
- Chạy WF04 tick end-to-end trên n8n cô lập với stub và fixture lịch; kiểm tra tick trùng và kết quả không rõ.
- Xác minh WF01 Phase 05 knowledge delta trên engine cô lập.
- Nếu được phê duyệt riêng, cập nhật WF03 draft SIMULATION-only qua helper guarded; giữ unpublished và hậu kiểm revision/graph.
- Runtime Docker acceptance cần cửa sổ triển khai được phê duyệt; không xóa/recreate MongoDB hoặc n8n.
- Live publish và VPS tiếp tục NOT RUN/BLOCKED nếu thiếu quyền và cấu hình đích phù hợp.
