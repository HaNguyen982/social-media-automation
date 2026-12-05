# Phase 09 — Nghiệm thu tích hợp và demo MVP

Tài liệu này phân biệt bằng chứng fixture, runtime được người vận hành xác nhận và các cổng chưa đạt. Một PASS trong fixture không được suy rộng thành runtime hoặc publish thật.

## Bảng acceptance

| Hạng mục | Kết quả hiện tại | Phạm vi bằng chứng / blocker |
|---|---|---|
| Backend API, eligibility, claim, lịch, knowledge, media | PASS trong fixture | Jest với MongoDB tạm và provider stub; phiên gần nhất 31/31 PASS (bao gồm T06-03 Buffer video stub). Nest build PASS; oxlint exit 0, có 3 warning fixture/comparator. |
| Frontend build và giao diện nghiệp vụ | PASS trong fixture | Next production build tạm; ESLint và TypeScript PASS; HTTP proxy smoke và Chrome kiểm tra Calendar lưu/reload cùng lọc Knowledge PASS. |
| WF01 tạo nội dung và provenance | PASS trong fixture tích hợp | `scripts/test_wf01_knowledge_n8n.py` chỉ load WF01 Phase 05; Ollama HTTP stub, Backend/MongoDB tạm. Bài giữ knowledge URL + revision, topic từ request, AI `NEEDS_REVIEW`; topic/source do model tạo bị bỏ. Không load WF02. |
| WF02 form review | BLOCKED | Targeted fixture xác nhận unauthenticated start GET 401, authenticated start GET 200 và content POST 200. GET waiting form `/form-waiting/<redacted>` timeout ở 15 giây, không có HTTP status. Chưa gửi quyết định, do đó approve/reject chưa xác minh. Lỗi cũ được báo ở line 249; harness hiện tại có request tương ứng quanh line 287–290. |
| WF03 SIMULATION | PASS trong engine cô lập; draft update USER-CONFIRMED | Người vận hành xác nhận PUT HTTP 200, revision `7b905ba6-e39a-4c8b-a113-0250e17a4f68`, candidate khớp và WF03 unpublished. Độc lập chạy candidate trên n8n fixture: một log SIMULATED, 0 claim/publish/provider request, SQLite fixture restore PASS. Runtime workflow chưa được thực thi, publish hay activate. |
| WF04 scheduled workflow | PASS trong fixture tích hợp | `scripts/test_wf04_schedule_e2e.py` chạy lịch tạo qua WF04 → Backend/MongoDB → WF01/Ollama stub. Một due job dispatch đúng một bài `PENDING_REVIEW`. Lịch PUBLISH thiếu medical verification bị `BLOCKED`; lịch PUBLISH đủ gate với identity synthetic chỉ dùng trong fixture ghi đúng một log `SIMULATED` sau nhiều tick, giữ content APPROVED và không có provider request. Identity này không phải người xác minh y khoa production. |
| Video | PASS trong fixture | FFmpeg/eSpeak tạo MP4 và SRT; lưu metadata, review revision và simulation log. Buffer Tus + GraphQL adapter được kiểm thử bằng loopback stub cho thành công, claim cạnh tranh và HTTP 503 không retry. Không gọi live; quyền `assets:write`, channel video eligibility, Docker volume và actual Buffer response chưa xác minh. Upload hiện giới hạn 100 MiB. |
| Reviewer y khoa production | BLOCKED | Chưa có định danh và quyền đủ chuyên môn được provision. Không tạo xác minh giả. |
| Docker Backend/Frontend deployment | USER-REPORTED PASS; independent verification NOT RUN | Người vận hành xác nhận image đã rebuild, Backend Healthy, Frontend localhost:13000, Health/Contents HTTP 200, 16 records, eligibility/revision fields và UI status separation. WF03 vẫn unpublished, pending executions trước deployment bằng 0. Không kiểm tra lại Docker daemon trong phiên này; MongoDB/n8n không được recreate bởi công việc này. |
| VPS/HTTPS | BLOCKED | Chưa có bằng chứng quyền truy cập, domain, TLS và tài nguyên môi trường đích. |
| Facebook/Buffer live | NOT RUN | Không gọi provider thật; cần cửa sổ và phê duyệt cụ thể cùng reviewer/fixture hợp lệ. |

## Regression test đã chạy ở checkpoint gần nhất

- Lượt regression đầu không đặt `PHASE031_TEST_WF03_FIXTURE`: 29 PASS, 1 SKIP (T031-01). Sau đó chạy đủ fixture:
  `cd backend && PHASE03_TEST_MONGOD=/tmp/social-media-phase03-mongo.Bp50M4/mongod PHASE06_TEST_TTS=/tmp/sma-media-tools.NWYMcQ/usr/bin/espeak-ng PHASE06_TEST_FFMPEG=/tmp/sma-media-tools.NWYMcQ/package/ffmpeg PHASE08_TEST_DBTOOLS=/tmp/sma-dbtools.5fEZZf/bin PHASE031_TEST_WF03_FIXTURE=/tmp/sma-wf03-preflight-xz08kjn0/wf03.draft.put.json npm test -- --runInBand` — 4 suite, 31/31 PASS, bao gồm SIMULATION video không gọi provider và không thay đổi trạng thái bài.
- `cd backend && npm run build && npm run lint` — build PASS, lint exit 0; 3 warnings hiện hữu trong test fixture và sort comparator.
- `cd frontend && npm run lint && npx tsc --noEmit` — PASS.
- Next production build tại bản sao trong `/tmp` và smoke qua loopback fixtures — PASS.
- Chrome browser fixture — PASS Calendar create/reload và Knowledge filters.
- WF02 E2E — BLOCKED ở dòng 249; không lặp lại trong checkpoint này.
- T06-03 — PASS trong Jest/MongoDB và Buffer HTTP stub: một trong hai publish cạnh tranh hoàn tất; kết quả provider `sent` ánh xạ Buffer/Facebook ID và trạng thái; HTTP 503 giữ content/video trong NEEDS_MANUAL_REVIEW, không gọi GraphQL lần hai. Provider thật không được gọi.
- WF03 engine fixture — PASS: một log SIMULATED, không có claim/publish/provider; bản SQLite restore có encrypted fixture credential kiểm tra integrity và chạy mô phỏng.
- WF04 engine fixture — PASS trigger-only: `python3 -B scripts/test_wf04_n8n_engine.py /tmp/sma-n8n-engine.Xy1QMu/node_modules/.bin/n8n`; ít nhất hai POST đã xác thực đến loopback stub, không có Backend/provider thật.
- WF04 schedule E2E — PASS trong fixture: `python3 -B scripts/test_wf04_schedule_e2e.py /tmp/sma-n8n-engine.Xy1QMu/node_modules/.bin/n8n /tmp/social-media-phase03-mongo.Bp50M4/mongod`; generation dispatches once; medical blocker is enforced; a separately eligible test fixture records one SIMULATION log with no provider configured and no published-state mutation. The reviewer identity is synthetic and test-only.
- WF01 knowledge engine fixture — PASS: `python3 -B scripts/test_wf01_knowledge_n8n.py /tmp/sma-n8n-engine.Xy1QMu/node_modules/.bin/n8n /tmp/social-media-phase03-mongo.Bp50M4/mongod`; workflow Phase 05 chạy với Ollama/Backend/MongoDB fixture, xác nhận source provenance, topic và AI review. WF02 không được load.

## Demo an toàn

1. Dùng backend/MongoDB riêng hoặc dữ liệu demo đã được người vận hành chuẩn bị; không dùng hồ sơ sức khỏe cá nhân.
2. Tạo bài từ Generator; xác nhận AI assessment riêng, bài ở trạng thái chờ duyệt và provenance lấy từ knowledge đã đối chiếu.
3. Dùng Posts để duyệt biên tập. Nội dung có medical `NEEDS_REVIEW` vẫn phải hiện blocker y khoa.
4. Nếu chưa có reviewer đủ thẩm quyền, dừng ở bước đó. Không giả lập medical verification trên runtime thật.
5. Tạo lịch trong Calendar và xác nhận tồn tại sau reload. Tick WF04 chỉ chạy trên fixture/provider stub cho đến khi được nghiệm thu.
6. Tạo video từ nội dung đủ điều kiện trong fixture, kiểm tra MP4/SRT; duyệt revision video fixture và chọn SIMULATION. Xác nhận chỉ có log mô phỏng.
7. Kiểm tra Logs/đối soát và phân biệt SIMULATED, PENDING_RECONCILIATION, PUBLISHED.

## Cổng còn mở trước nghiệm thu cuối

- WF02 form timeout còn BLOCKED; targeted trace xác nhận Basic Auth và POST form start chạy, nhưng waiting GET treo. Cần thu được execution/redirect evidence trước khi sửa. Sau khắc phục phải chứng minh approve và reject, không bỏ auth hoặc gate người duyệt.
- Eligible scheduled publishing mới được xác minh qua Jest/provider stub; chưa chạy E2E khi đủ eligibility. Runtime WF04 chưa xác minh. Chỉ thêm medical reviewer fixture nếu không giả mạo định danh/chuyên môn.
- WF01 Phase 05 fixture đã PASS; cần đối chiếu runtime export/draft khi tới maintenance window được phê duyệt.
- WF03 draft SIMULATION-only đã được operator xác nhận cập nhật ở revision `7b905ba6-e39a-4c8b-a113-0250e17a4f68`; vẫn unpublished. Không lặp PUT; runtime execution/activation còn chưa xác minh.
- Runtime Docker acceptance cần cửa sổ triển khai được phê duyệt; không xóa/recreate MongoDB hoặc n8n.
- Live publish và VPS tiếp tục NOT RUN/BLOCKED nếu thiếu quyền và cấu hình đích phù hợp.
