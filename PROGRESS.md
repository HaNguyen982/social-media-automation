# Tiến độ và bằng chứng

## Phase 00 — Đã được người dùng chấp nhận

Kiểm tra ngày 03/12/2026 theo giờ host. Phạm vi gồm audit tĩnh và probe HTTP đọc. Smoke probe PASS theo từng dòng dưới đây. Jest, E2E nghiệp vụ, chạy workflow và đăng bài đều NOT RUN trong Phase 00. Phê duyệt Phase 00 và cho phép sửa source ở Phase 03 do người dùng cung cấp.

| ID | Kiểm tra | Kết quả thực tế và phạm vi |
| --- | --- | --- |
| P00-01 | Hệ điều hành | PASS. `/etc/os-release` báo Ubuntu 24.04. |
| P00-02 | Frontend | PASS. GET `127.0.0.1:13000/login` trả HTTP 200. Không gửi thông tin đăng nhập. |
| P00-03 | n8n | PASS. GET `127.0.0.1:15678/healthz` và `/healthz/readiness` đều HTTP 200. Chưa đối chiếu workflow runtime. |
| P00-04 | Frontend → Backend | PASS. GET `/api/backend/health` trên Frontend trả HTTP 200 và phản hồi đúng health controller. [HealthController](backend/src/health.controller.ts#L4). |
| P00-05 | Frontend → Backend → MongoDB | PASS. GET `/api/backend/contents?status=PUBLISHED` trả HTTP 200 với JSON array. Chỉ ghi mã và kiểu JSON, không ghi nội dung bản ghi. [Controller](backend/src/contents/contents.controller.ts#L38), [Mongo query](backend/src/contents/contents.service.ts#L50). |
| P00-06 | Ollama từ host | PASS trên `172.17.0.1:11434/api/tags`, HTTP 200 và có `qwen2.5:3b`. Probe `127.0.0.1:11434` FAIL với connection refused. `ss` xác nhận bind tại địa chỉ bridge. Đường n8n → Ollama NOT RUN. |
| P00-07 | Docker runtime và workflow runtime | BLOCKED. `docker compose ls` báo permission denied ở Docker socket. Compose và export được audit tĩnh. Không có bằng chứng trực tiếp về container, volume, workflow activation, credential mapping hoặc URL thực tế. |
| P00-08 | Workflow export | PASS đối với kiểm kê tĩnh. Có 5 JSON hợp lệ với node tổng WF01/WF02/WF03 Dynamic lần lượt 14/13/24, số node nối từ trigger bật là 13/13/24. Kiểm thử chức năng và đối chiếu runtime NOT RUN. |

### Đối chiếu công việc đã báo cáo

| Công việc | Kết luận Phase 00 |
| --- | --- |
| Docker hóa bốn dịch vụ, Docker networking | Dockerfiles và Compose hiện diện. Frontend/n8n HTTP PASS, Frontend → Backend → MongoDB PASS. Cấu hình mạng/port thực tế và health từng container chưa đối chiếu với Docker. |
| MongoDB backup/restore | Truy vấn hiện tại PASS. Backup, restore, số lượng và tính đầy đủ dữ liệu chưa có biên bản đã lọc. |
| n8n backup/restore, encryption key và credential migration | n8n readiness PASS. Cấu hình volume và biến key có trong Compose. Restore, key đúng và credential dùng được chưa được kiểm tra. |
| Đồng bộ webhook secret, Backend API key, đổi URL workflow đang active | Tĩnh có server-side secret/key và thay đổi cấu hình là thông tin bàn giao. Chưa xác minh value parity, runtime auth hoặc webhook URL. Export còn target Backend qua host-gateway hoặc placeholder. |
| n8n → Ollama | HTTP và model trên bridge đã xác nhận từ host. Chưa kiểm tra từ trong n8n. |
| Sinh bài và duyệt bài từ Frontend | Có đường source và được báo cáo hoạt động. Chưa chạy ghi dữ liệu hoặc kiểm chứng một execution trong Phase 00. |
| Đăng Facebook qua Buffer trước đây | README ghi đã đăng một bài. Handover xác định đây là môi trường trước. Chưa có trace/ID đã lọc đi kèm và chưa xác nhận đăng thật từ môi trường mới. [README](README.md#L30). |

### Phase và blocker

| Phase | Trạng thái | Chờ xử lý hoặc đầu vào |
| --- | --- | --- |
| 00 | Đã chấp nhận | Bằng chứng Phase 00 giữ nguyên phạm vi. |
| 03 | READY FOR REVIEW | Source, export và kiểm thử cô lập đã hoàn tất. Xác minh thật chờ người được chỉ định. Docker và runtime workflow chưa cập nhật. |
| 04 | Chưa bắt đầu | Hoàn thành gate Phase 03, xác nhận mốc giờ và chủ đề demo hoặc dùng mặc định sprint. |
| 05 | Chưa bắt đầu | Nguồn mẫu và người duyệt provenance. |
| 06 | Chưa bắt đầu | TTS có quyền, visual có license, năng lực render. Publish live cần quyền kênh thử và asset hosting phù hợp. |
| 07 | Chưa bắt đầu | Hợp đồng API của Phase 03–06. |
| 08 | Chưa bắt đầu / deploy thật BLOCKED | Chưa có bằng chứng VPS, quyền SSH, DNS/TLS và tài nguyên. |
| 09 | Chưa bắt đầu | Môi trường thử cô lập và bằng chứng ca PASS/FAIL theo [TEST_PLAN.md](TEST_PLAN.md). |

Git trước audit ở `main…origin/main`, có hai file Frontend đã sửa và năm file Docker/Compose chưa theo dõi. Danh sách và phạm vi ở [biên bản audit](docs/PHASE_00_AUDIT.md#phạm-vi-và-git). Không commit/push trong Phase 00.

## Phase 03 — READY FOR REVIEW

Bằng chứng độc lập của Phase 03 chỉ đến từ build, MongoDB fixture riêng, graph export với provider stub và một tiến trình Next.js tạm. Báo cáo hoạt động sinh bài, duyệt bài và lần đăng Facebook trước đây vẫn thuộc bằng chứng bàn giao ở Phase 00.

| Mốc | Trạng thái | Bằng chứng |
| --- | --- | --- |
| Source Backend, Frontend và workflow exports | Hoàn tất | Có policy chung, xác minh theo fingerprint, claim theo attempt, UI theo lý do Backend và WF03 SIMULATION mặc định. [Báo cáo](docs/PHASE_03_REPORT.md) |
| Regression Backend | PASS | `PHASE03_TEST_MONGOD=/tmp/social-media-phase03-mongo.Bp50M4/mongod npm test -- --runInBand` từ `backend`. 4 suite, 21 test PASS. MongoDB 7.0.28 qua Unix socket fixture, provider stub. |
| Frontend render | PASS | `node --test frontend/test/phase03-publishing-status.test.cjs` từ root. 1 test PASS. |
| Smoke Next.js fixture | PASS | Chạy `next start --hostname 127.0.0.1 --port <fixture-port>` từ bản build tạm với hai API đích loopback stub. Admin cookie, sai Origin, reviewer key, route log nội bộ, eligibility 409, fingerprint cũ và một webhook acknowledgement đều đúng. |
| Build | PASS | `npm run build` tại Backend và bản sao Frontend ở `/tmp`, dùng Next 14.2.35. Frontend không dùng env runtime hoặc Backend thật. |
| Docker deploy | NOT RUN | Cần phê duyệt rebuild/recreate riêng. Docker socket bị từ chối ở Phase 00. |
| n8n runtime | NOT RUN | Chỉ kiểm thử graph export bằng fixture. Chưa sửa, import, activate hoặc thực thi workflow thật. |
| Xác minh bởi người được ủy quyền | BLOCKED | Cần chỉ định reviewer đủ chuyên môn và provision credential riêng vào môi trường được phê duyệt. |
| Đăng Facebook thật | NOT RUN | Chưa được phép chạy live. Không gọi Buffer/Facebook trong giai đoạn này. |
| Legacy E2E scaffold (`npm run test:e2e`) | NOT RUN | Script này dùng AppModule và có thể kết nối MongoDB theo cấu hình môi trường. Các ca Phase 03 dùng module fixture riêng. |

Lượt Jest đầu có 5 case workflow thất bại vì fixture dùng Date thay cho giao diện `$now.toISO()` của n8n. Đã sửa adapter và chạy lại. Lượt cuối đã bổ sung provider pending và timeout. Checksum xác nhận hai diff Frontend có trước audit và năm tệp Docker/Compose giữ nguyên.

## PHASE 03.1 — READY FOR DEPLOYMENT APPROVAL

Phase 03 source và kiểm thử cô lập được người dùng chấp nhận tạm thời. Rà soát tĩnh và HTTP GET trước triển khai đã hoàn tất. Frontend login, Backend health qua Next, đọc nội dung MongoDB và n8n health/readiness đều HTTP 200. Nội dung đang phục vụ chưa có hợp đồng Phase 03. Docker socket báo permission denied nên container/image ID, volume mapping thực tế và rollback image chưa được xác minh. Bản workflow đang publish và execution dở chưa đối chiếu, vì vậy cần cửa sổ bảo trì trước cutover.

Người dùng đã phê duyệt sudo **chỉ đọc** cho inventory. Đã thử đúng nhóm lệnh được duyệt nhưng sudo yêu cầu terminal và mật khẩu, nên chưa thu được kết quả Docker hoặc xác minh image rollback. Chờ người vận hành chạy khối inventory trong terminal đã xác thực. Rebuild/recreate, thay đổi cấu hình reviewer, publish hoặc chạy workflow đều chưa thực hiện và cần phê duyệt riêng. [Cổng phê duyệt, lệnh triển khai và rollback](docs/PHASE_03_1_DEPLOYMENT.md)

## PHASE 03.1 — READY FOR WORKFLOW SYNCHRONIZATION APPROVAL

Người dùng xác nhận đã rebuild Backend và Frontend, Backend healthy, WF03 Dynamic unpublished, và có 0 execution chờ trước deployment. Hai tag rollback `social-media-automation-laptop-backend:pre-phase03` và `social-media-automation-laptop-frontend:pre-phase03`, SQLite integrity OK và số lượng backup 5 workflows/5 credentials là báo cáo của người dùng.

Kiểm tra độc lập xác nhận Frontend login, Backend health, đọc nội dung và n8n readiness đều 200. API hiện trả 16/16 bản ghi có eligibility và fingerprint. Hai đường dẫn backup tồn tại. Docker socket vẫn từ chối, ba GET workflow trả 401, chưa kiểm chứng image local, revision/activation hiện tại, credential mapping và khả năng restore. Một bản ghi PUBLISHING đồng thời thuộc hai bản ghi NEEDS_MANUAL_REVIEW. Có thêm một bản ghi PUBLISHED/PENDING. Đã ghi kết quả bằng truy vấn GET, giữ nguyên dữ liệu.

Regression MongoDB/provider stub 18/18 PASS, test render 1/1 PASS, Next build cô lập PASS. Sửa nhãn ở source, chưa recreate Frontend để áp dụng. Chỉ đề xuất đồng bộ draft WF03 theo đúng ID sau khi có snapshot xác thực và phê duyệt. [Kết quả, lệnh và cổng nghiệm thu](docs/PHASE_03_1_WORKFLOW_SYNC.md)

## PHASE 03.1 — READY FOR WF03 DRAFT UPDATE APPROVAL

Người vận hành xác nhận API n8n trả HTTP 200 với key được cấp. WF01 và WF02 active, có 14 và 13 node. WF03 Dynamic unpublished, có 24 node. Đã ghi đủ ID và revision biết trước trong tài liệu triển khai. [Bằng chứng người vận hành](docs/PHASE_03_1_DEPLOYMENT.md#bằng-chứng-n8n-bổ-sung-sau-triển-khai)

Đã chuẩn bị helper GET-only. Kiểm tra nhập key không echo bằng PTY fixture, đối chiếu Swagger local và response workflow fixture đều PASS. Jest MongoDB cách ly/provider stub 19/19 PASS, gồm T031-01 chạy candidate từ helper. Runtime preflight có xác thực và nghiệm thu trên n8n cô lập chưa chạy trong phiên này. Chờ kết quả đã lọc từ lần chạy của người vận hành và phê duyệt riêng trước thao tác ghi draft WF03. [Helper và cổng nghiệm thu](docs/PHASE_03_1_WORKFLOW_SYNC.md#chạy-preflight-chỉ-đọc)

## PHASE 03.1 — READY FOR GUARDED WF03 DRAFT UPDATE

Người vận hành xác nhận authenticated preflight PASS. WF01 khớp toàn bộ, WF02 khác trigger, WF03 unpublished đúng revision `3e5fab6f-85f1-419b-abf9-2750e2cb3103`. Đã kiểm tra thực tế file candidate `0600`, thư mục `0700`, SHA-256 trùng bằng chứng bàn giao và hợp đồng Swagger local PASS. Webhook path/ID khớp export, reference runtime có mặt, các HTTP node tới được chỉ truy cập Backend cho GET nội dung hoặc log. Export LIVE-capable có checksum không đổi.

Helper guarded update đã qua 14/14 test mock API. Jest 19/19 PASS dùng candidate thực tế với Backend, MongoDB và provider stub cô lập. Chưa gửi PUT runtime, chưa publish hoặc activate WF03. Các bước tiếp theo chỉ áp dụng sau phê duyệt riêng. [Discrepancy, lệnh guarded update và bằng chứng](docs/PHASE_03_1_WORKFLOW_SYNC.md)

## PHASE 03.1 — DRAFT UPDATE RECONCILIATION READY

Người vận hành đã xác nhận thử PUT một lần cho WF03 và nhận thông báo hậu kiểm không xác nhận candidate. Đã kiểm tra SHA-256 và quyền của candidate/rollback, cả hai không đổi. Swagger local xác nhận candidate gốc có `description: null` sai kiểu chuỗi tùy chọn. Đã sửa validator và comparator cục bộ, gồm đối chiếu folder thực tế và phân biệt lỗi PUT với lỗi hậu kiểm. Không tạo payload gửi lại hoặc sửa hai file gốc.

Runtime WF03 là `UNKNOWN` vì GET không xác thực trả HTTP 401. Chưa xác minh độc lập trạng thái hiện tại của WF01/WF02. Helper chẩn đoán mới chỉ dùng GET và báo độ lệch đã lọc. Dừng trước mọi PUT, rollback, publish và lần chạy workflow. [Runbook đối soát](docs/PHASE_03_1_WORKFLOW_SYNC.md)

Kiểm thử cục bộ PASS với 16 test guarded update, 11 test chẩn đoán và self-test graph. Chạy không có terminal vẫn xác minh được hai artefact, dừng trước bước nhập key và trả đúng một dòng `RESULT=UNKNOWN`.

## PHASE 03.1 — CORRECTED CANDIDATE READY FOR UPDATE

Người vận hành xác nhận đối soát có xác thực trả `RESULT=NOT_APPLIED`. WF03 `sb3fWNQ16evIvHbv` vẫn ở revision `3e5fab6f-85f1-419b-abf9-2750e2cb3103`, `active=false`, `activeVersionId=null`, `archived=false`, cấu hình khớp rollback snapshot. WF01 và WF02 vẫn active, revision và chỉ số đối chiếu khớp bằng chứng trước. Graph WF03 runtime cũ vẫn có đường LIVE. **Đã đóng lần cập nhật trước, không rollback.**

Candidate mới `/tmp/sma-wf03-preflight-xz08kjn0/wf03.draft.put.json` có SHA-256 `377d61b8a875b0f09ba85c5ec882121c6b730880274b3b84fc53e2ffdd721d79`, file `0600`, thư mục `0700`. Diff dữ liệu duy nhất là bỏ `description: null`. Full request schema Swagger 1.1.1 và graph SIMULATION-only PASS. Một trigger tới được 16 node, ba thao tác HTTP đều là GET content hoặc POST simulation log.

PASS 30/30 mock/fixture, gồm 27 ca cũ và 3 ca mới về schema lồng nhau và lỗi PUT đã lọc. Candidate mới PASS 19/19 Jest trên MongoDB/provider stub cô lập. Hai artefact sự cố và export LIVE-capable giữ nguyên checksum. Chưa PUT, publish, activate hoặc chạy workflow runtime. [Lệnh cập nhật có kiểm soát](docs/PHASE_03_1_WORKFLOW_SYNC.md#cổng-hiện-tại--candidate-đã-sửa)

## Sprint MVP tự chủ — checkpoint nền Phase 03

Nhánh `codex/mvp-development` tạo từ `50761d3`, trùng ref `origin/main` khi kiểm tra GitHub. Đã chạy lại 30/30 mock Python, 22/22 Jest với MongoDB/stub cô lập, 1/1 test render, build NestJS và build Next.js tạm. Candidate WF03 vẫn đúng SHA-256. Bước ghi draft chờ người vận hành nhập credential qua terminal và xác nhận. Các phase độc lập tiếp tục trong nhánh development.

### Phase 04 — Lập lịch tạo bài và mô phỏng xuất bản

Checkpoint nền Phase 03 `14b3782` đã push và đối chiếu ref trên GitHub. Phase 04 thêm collection lịch, API đặt/hủy/đọc lịch, Calendar với giờ Việt Nam và export WF04 tick mỗi phút. Tick claim nguyên tử. Lịch xuất bản kiểm lại fingerprint và eligibility trên Backend rồi ghi log SIMULATION. Lịch tạo chỉ ghi đã chuyển yêu cầu khi WF01 tiếp nhận. Job có kết quả chưa rõ giữ trạng thái để đối chiếu.

Jest với MongoDB tạm và webhook stub PASS 25/25. Build NestJS, TypeScript và lint Next.js PASS. WF04 chưa nhập hoặc chạy ở runtime. Bước giao nhận là cấu hình `N8N_WF01_WEBHOOK_URL` cho Backend và bind HTTP Header Auth của WF04 trong hệ đích khi được duyệt. Tiếp tục Phase 05 với API tri thức và provenance WF01.

### Phase 05 — Kho tri thức và truy xuất nguồn

Checkpoint Phase 04 `7c7b579` đã push và đối chiếu ref GitHub. Kho tri thức hỗ trợ CRUD, tìm kiếm, hai nhóm Đông/Tây y, loại bệnh/biện pháp chăm sóc và đối chiếu nguồn theo revision. Generator và export WF01 Phase 05 lấy context đã đối chiếu. Backend kiểm lại revision khi lưu bài, giữ nguồn từ DB và fingerprint gắn provenance. [Nguồn mẫu và quy trình WF01](docs/PHASE_05_KNOWLEDGE.md)

Jest/MongoDB tạm PASS 26/26, gồm quyền truy cập, URL HTTPS, nguồn gốc bài và revision cũ bị chặn. Nest build, Next.js TypeScript và lint PASS. Chờ chạy WF01 Phase 05 với Ollama/stub trên engine cô lập. Bước kế tiếp là render video và kiểm soát review file media.

### Phase 03.1 bổ sung — Engine n8n cô lập

Candidate đã sửa chạy PASS qua n8n 2.46.7 với SQLite tạm, HTTP stub và credential thử. Webhook gửi body yêu cầu `LIVE`, tạo đúng một log `SIMULATED`, ghi nhận 0 request claim/publish/provider và nội dung fixture giữ APPROVED. Chờ kết quả cập nhật draft có xác thực trong môi trường đích. Chưa có phê duyệt publish WF03.

### Phase 06 — Video và phụ đề

Phase 05 `e16f9e7` đã push và đối chiếu GitHub. API video sử dụng nội dung đủ điều kiện, Ollama khi cấu hình hoặc trích bài có nhãn, eSpeak tiếng Việt và FFmpeg. Template tự vẽ bằng FFmpeg, có phụ đề SRT theo độ dài từng đoạn WAV, bản MP4 preview/tải trong phiên quản trị. Reviewer xác thực từ Backend duyệt revision video riêng. Mô phỏng yêu cầu cả phiên bản bài và video hợp lệ, có chống log trùng.

Jest/MongoDB tạm PASS 28/28 với FFmpeg/eSpeak thật, Ollama stub và provider xuất bản cô lập. Nghiệm thu provider video thật chờ quyền, media hosting và Fanpage thử. Bước tiếp theo là bỏ dữ liệu mock ở dashboard và nối lịch sử thực tế.

### Phase 07 — Dashboard, lịch sử và trạng thái vận hành

Phase 06 `2470a9a` đã push và đối chiếu GitHub. Dashboard lấy dữ liệu từ API, biểu đồ nhóm theo ngày tạo, nhật ký phân biệt mô phỏng và gửi thật. Các trang quản trị truy vấn lịch sử, đối soát, cấu hình và trạng thái n8n. Lịch sử, dữ liệu nội dung và media proxy yêu cầu xác thực. Luồng đăng nhập chỉ chuyển hướng nội bộ.

PASS 28/28 Jest, build Next.js, lint và smoke Next.js qua stub HTTP với login, CSRF, GET bảo vệ và lý do thiếu xác minh. Audit npm phát hiện advisories Mongoose và Next/PostCSS. Xử lý bản vá trong Phase 08 trước chuẩn bị deploy công khai.

### Phase 08 — Cấu hình triển khai và diễn tập restore

Phase 07 `efe5ff1` đã push và đối chiếu GitHub. Duy trì Compose laptop, bổ sung media volume, renderer trong image, readiness MongoDB và tùy chọn Caddy HTTPS cho VPS. Biến môi trường mẫu chỉ chứa mặc định công khai hoặc để trống. [Runbook triển khai và phục hồi](docs/PHASE_08_DEPLOYMENT.md)

Đã cập nhật Next.js 16.5.0, React 19.3.1 và Mongoose 9.12.2 sau khi audit phát hiện advisory. `npm audit --omit=dev` báo 0 advisory cho Backend và Frontend. Compose validate, Caddy validate, Next build/lint/smoke và 30/30 Jest PASS. Đã dump/restore MongoDB fixture bằng Database Tools 100.20.1 vào namespace mới và kiểm tra bài cùng lịch sử reviewer. Chưa build image/recreate Docker trong phiên này, chưa deploy VPS và chưa restore backup n8n đích. Bước tiếp theo là nghiệm thu workflow và tổng hợp demo.

### Phase 09 — Nghiệm thu tích hợp (đang thực hiện)

WF02 E2E: **BLOCKED** tại `scripts/test_mvp_n8n.py:249`: `request(opener, waiting, headers={'Authorization': basic}, expected=200)` chờ GET `formWaitingUrl`; helper HTTP có timeout 15 giây và request không nhận được phản hồi trước timeout. Không chạy lại test hoặc điều tra n8n internals theo chỉ thị. WF01 n8n → Ollama stub → Backend/MongoDB đã PASS trong fixture độc lập. WF02 approve/reject chưa được xác minh end-to-end; giữ nguyên gate người duyệt. Quay lại trong final integration.

Kiểm kê source: Phase 04–08 triển khai; unit/integration API, render video, Next smoke và khôi phục SQLite cô lập có bằng chứng đã ghi ở trên. WF03 candidate chạy trên n8n cô lập với payload LIVE nhưng chỉ một log SIMULATED và không gọi provider. Chưa có bằng chứng PUT draft WF03 trên runtime đích. Docker image mới chưa build/recreate; Docker runtime, WF04 credential/runtime, VPS/HTTPS và live Facebook/Buffer chưa xác minh.

Kiểm thử tiếp tục độc lập WF02: Backend Jest 4 suite, 30/30 PASS khi bật `PHASE031_TEST_WF03_FIXTURE`; lượt đầu không bật biến đó cho 29 PASS/1 SKIP đã được thay thế. Nest build PASS; oxlint exit 0 với 3 warning fixture/comparator. Frontend ESLint và `tsc --noEmit` PASS. Next production build trong `/tmp`, smoke qua HTTP stub PASS; Chrome xác nhận Calendar lưu/reload và Knowledge lọc `kind=DISEASE` + `tradition=WESTERN`, chỉ hiển thị fixture khớp. Thay đổi bộ lọc Knowledge có kiểm thử Jest API và browser fixture.

Kiểm kê phạm vi hiện tại: Phase 03–08 source implementation có sẵn; runtime/deployment acceptance còn phần chưa đạt. Trong Phase 09, WF01, WF03 và WF04 fixture độc lập PASS; WF02 form BLOCKED. WF04 end-to-end fixture tạo một draft duy nhất, giữ medical blocker và mô phỏng lịch đủ gate không gọi provider. Người vận hành xác nhận Backend/Frontend images đã rebuild, Backend Healthy, Health/Contents HTTP 200, 16 nội dung có field eligibility/revision; bằng chứng chưa được độc lập kiểm tra lại trong phiên này. Reviewer y khoa production chưa được provision; draft WF03 runtime chưa cập nhật; VPS/HTTPS và Facebook/Buffer live chưa chạy. Dữ liệu nội dung đang phục vụ không bị sửa.

WF01 Phase 05 đã được chạy targeted riêng bằng `scripts/test_wf01_knowledge_n8n.py`: n8n 2.46.7 fixture + Ollama stub + Backend/MongoDB tạm PASS. Bài giữ `sourceUrls` và `knowledgeRefs.revision` từ knowledge đã đối chiếu, lấy topic từ request (bỏ topic/URL do model tạo), trạng thái `PENDING_REVIEW`, AI `NEEDS_REVIEW`. WF02 không được load trong ca này. WF04 trigger-only PASS; đã tiếp tục PASS đầy đủ chuỗi job đã lưu → WF04 → Backend → WF01/MongoDB như ghi bên dưới.

WF04 schedule E2E PASS: `scripts/test_wf04_schedule_e2e.py` chạy n8n fixture → Backend/MongoDB tạm → WF01/Ollama stub. Lịch GENERATE được dispatch một lần và sinh đúng một `PENDING_REVIEW`; lịch PUBLISH cho bài editorial-approved nhưng AI `NEEDS_REVIEW` bị `BLOCKED`. Lịch PUBLISH đủ eligibility trong fixture dùng identity synthetic riêng cho test-only authorization plumbing, ghi đúng một log SIMULATION sau nhiều tick, content vẫn APPROVED, IDs/ngày đăng rỗng, không cấu hình/call provider. Identity này không chứng minh năng lực chuyên môn và không được dùng production. E2E live và runtime WF04 còn NOT RUN.

Tiến độ source tiếp tục dưới checkpoint hiện tại; cổng workflow/runtime có yêu cầu credential hoặc quyền riêng được ghi ở cuối file. Giữ script E2E WF02 đang BLOCKED riêng cho final integration.

### Phase 06 — Tích hợp video Buffer qua adapter

T06-03 được triển khai và kiểm thử bằng provider stub loopback: upload Tus cho video MP4 không quá 100 MiB, tạo GraphQL `createPost` với asset `video.id`, chỉ coi bài là đã đăng khi Buffer trả `sent`, ID, thời gian và URL Facebook đúng định dạng. Media dùng review theo revision cùng eligibility/atomic claim của Backend. Hai yêu cầu đồng thời chỉ cho một request tới provider. Khi phản hồi không rõ/lỗi sau claim, content và video chuyển sang NEEDS_MANUAL_REVIEW và lần gửi sau bị chặn; không tự reset claim. Jest hiện tại 31/31 PASS, build Nest và lint exit 0 với 3 warning đã có. Chưa gọi Buffer thật; scope `assets:write`, quyền đăng video của channel, Docker runtime và kết quả thực tế vẫn NOT VERIFIED.

### Checkpoint Git Phase 09 — 04/12/2026

- `77a1d57` — Knowledge filters Backend/Frontend, API và browser fixture; audit requirements và acceptance report. Push thành công lên `origin/codex/mvp-development`, remote SHA khớp.
- `e02f374` — WF01 Phase 05 provenance E2E riêng và WF04 schedule trigger fixture. Push thành công, remote SHA khớp.
- `7d74de6` — WF04 → Backend → WF01 scheduled-generation E2E và medical verification blocker. Push thành công, remote SHA khớp.
- `f9284dc` — Đối chiếu ma trận yêu cầu, trạng thái phase và checkpoint evidence. Push thành công, remote SHA khớp.
- `a9daf8c` — Ghi regression 30/30 và cập nhật W01/W04 evidence. Push thành công, remote SHA khớp.
- `44760b8` — Ghi checkpoint hashes Phase 09. Push thành công.
- `0c4e4d3` — Bind Backend listener theo `HOST`; build và WF01/WF04 fixtures xác nhận loopback readiness. Push thành công.
- `1322947` — Buffer video adapter, provider stub, SIMULATION gate, UI và tài liệu. Push thành công; Backend regression 31/31, Nest build/lint, Frontend lint/TypeScript và Compose validation PASS.
- `39bb876` — Ghi kết quả video stub và cập nhật acceptance/checkpoint status. Push thành công.
- `236b0ac` — WF04 eligible scheduled-publish E2E: fixture đủ gate chỉ ghi SIMULATION một lần, giữ content APPROVED và không gọi provider. Push thành công.
- `6053db9` — Ghi checkpoint WF04 E2E vào progress. Push thành công.
- `99dec83` — Ghi eligible schedule E2E progress checkpoint. Push thành công.
- `7cf269c` — Tách bằng chứng deployment do người vận hành xác nhận khỏi runtime verification độc lập. Push thành công.
- Các test trên đều chạy bằng dịch vụ/credential/provider fixture cô lập; không có live publish, n8n runtime mutation hoặc MongoDB production write.
- Worktree giữ `scripts/test_mvp_n8n.py` chưa theo dõi riêng vì WF02 E2E BLOCKED tại dòng 249; file không nằm trong các checkpoint video. Không có thay đổi nguồn nào khác bị stage cùng milestone.

Backend bind-host diff sau đó đã được kiểm chứng qua WF01/WF04 n8n fixture: NestJS khởi động với `HOST=127.0.0.1`, readiness/API đều truy cập được qua loopback. `npm run build` cũng PASS. Chỉ `scripts/test_mvp_n8n.py` chứa workflow E2E chưa commit ở worktree hiện tại.

### Checkpoint hiện tại — 04/12/2026

- Phase 06 Buffer video adapter: source, UI, Compose variable mapping và T06-03 provider-stub coverage đã push tại `1322947`; backend regression 31/31, build/lint, Frontend lint/TypeScript và Compose syntax PASS. Không gọi Buffer/Facebook thật.
- Phase 04 scheduled publish: `scripts/test_wf04_schedule_e2e.py` targeted PASS sau nhiều tick: GENERATE một draft; medical blocker ngăn bài chưa đủ gate; bài fixture đủ gate chỉ nhận một log SIMULATION, giữ content APPROVED và không gọi provider. Synthetic reviewer chỉ là fixture, không phải người có chuyên môn.
- Runtime deploy Backend/Frontend có bằng chứng người vận hành xác nhận tại [deployment record](docs/PHASE_03_1_DEPLOYMENT.md#bằng-chứng-triển-khai-backendfrontend-do-người-vận-hành-xác-nhận); chưa kiểm tra Docker daemon/image/volume độc lập trong checkpoint này.
- WF02 E2E vẫn **BLOCKED** đúng tại `scripts/test_mvp_n8n.py:249`: GET `formWaitingUrl` không phản hồi trong timeout 15 giây. Không đọc n8n internals hoặc chạy lại test theo chỉ thị; approval/rejection E2E chưa PASS.
- Git: `53b37a0` (sau checkpoint deployment `7cf269c`) đã push lên `origin/codex/mvp-development`; worktree giữ nguyên script `scripts/test_mvp_n8n.py` chưa theo dõi, không đưa vào commit.
- Cổng còn cần người vận hành: nhập n8n key qua terminal cho guarded WF03 draft update và xác nhận riêng thao tác PUT; cấp reviewer y khoa có thẩm quyền nếu cần xác minh thật; cho phép inventory/rebuild Backend/Frontend khi cần; cung cấp VPS/domain và Buffer/Facebook channel/scope test nếu muốn nghiệm thu ngoài fixture. Không gửi secret trong hội thoại.
- Tiếp tục ở final integration sau khi các đầu vào này có; tại đó quay lại WF02 với test/trace riêng mà không bỏ auth hoặc human-review gate.

### Phase 09 — cập nhật sau xác nhận WF03 và diagnostic WF02

- **WF03 draft — USER-CONFIRMED PASS**: operator báo PUT duy nhất thành công HTTP 200, revision `7b905ba6-e39a-4c8b-a113-0250e17a4f68`, khớp candidate SIMULATION-only và vẫn unpublished. Không lặp PUT. **Engine fixture — INDEPENDENT PASS**: một log SIMULATED, 0 claim/provider/published callback. Không phải runtime execution.
- **WF02 — BLOCKED, diagnostic targeted**: `python3 -B scripts/test_mvp_n8n.py ... --wf02-only`, toàn bộ n8n 2.46.7, NestJS, MongoDB và credentials là fixture mới trong `/tmp`. Lần cuối quan sát unauthenticated start GET `401`, authenticated start GET `200`, content selection POST `200`; waiting GET hết timeout 15s, status HTTP không có, redirect chain rỗng. Path/token không ghi log. SQLite tạm được mở `mode=ro`: execution gần nhất có `status=waiting`, `finished=0`, `waitTill=3000-01-01 00:00:00.000`. Điều này chứng minh execution đã pause tại waiting node; chưa chứng minh endpoint resume phục vụ form. Không có quyết định approve/reject được gửi, nên cả hai đường vẫn NOT VERIFIED. Không tăng timeout.
- Script diagnostic chưa commit và vẫn là thay đổi WF02 chưa hoàn tất; `py_compile` PASS. Không stage cùng tài liệu độc lập. Cần xác định lỗi serving `/form-waiting` trong fixture hoặc giới hạn engine/test harness rồi chứng minh cả approve và reject.
- Các bằng chứng deployment Docker/API/UI gồm 16 bài vẫn USER-REPORTED; chưa có phép đo Docker runtime độc lập trong checkpoint. VPS/HTTPS, reviewer y khoa production và live provider tiếp tục BLOCKED/NOT RUN. Trạng thái tổng thể Phase 09 **CHƯA ĐẠT acceptance cuối** vì WF02 form E2E còn BLOCKED và runtime acceptance thiếu phép đo độc lập.
- Các tài liệu cập nhật: `TEST_PLAN.md`, `docs/PHASE_03_1_DEPLOYMENT.md`, `docs/PHASE_03_1_WORKFLOW_SYNC.md`, `docs/PHASE_09_ACCEPTANCE.md`. Lệnh triển khai backend/frontend chưa chạy; không tác động MongoDB/n8n hoặc publish.
- Checkpoint tài liệu WF03/WF02: commit `b01e2864566806a6baafec4d30d862c2d4a8fa57`, push `origin/codex/mvp-development` PASS; `git ls-remote` khớp SHA. Harness `scripts/test_mvp_n8n.py` tiếp tục untracked/chưa commit do WF02 còn BLOCKED.
# Muse Integration PoC — Phase A (2026-12-04)

- **Phạm vi:** module NestJS cô lập, MongoDB collection riêng, job ARTICLE/ARTICLE_WITH_IMAGE/VIDEO, auth Muse bằng SHA-256 token hash, atomic claim/submit, xác thực signature và media storage trong volume hiện có. Feature mặc định tắt.
- **n8n:** export mới WF05 inactive, dùng internal credential mapping từ workflow repository; manual synthetic topic → create → wait → status → outcome. Không import/chạy runtime; không sửa WF01–WF04.
- **Tunnel:** gateway Node route allowlist chỉ forward Muse agent POST, host binding loopback qua Compose profile tùy chọn. Chưa pull image, tạo/chạy service hoặc khởi chạy tunnel.
- **Test:** isolated Mongo PoC HTTP integration 7/7 PASS; toàn Backend Jest 4 suites passed, 27 passed/4 skipped; gateway stub 1/1 PASS; Backend build PASS; Compose parse PASS; workflow static structural checks PASS. Backend lint exit 0, có 3 warning cũ trong WF03 fixture/test, không thuộc code PoC.
- **External evidence:** Muse Cloud chưa được kết nối; khả năng polling/scheduled execution, multipart uploads, TTS/image/video generation chưa xác minh. Facebook/Buffer và runtime n8n không được gọi.
- **Git:** branch `codex/mvp-development`, base HEAD `9ee14fdf16392c753915a134cc46a95145c9172d`; worktree ban đầu có `scripts/test_mvp_n8n.py` untracked và được giữ nguyên.
- **Git checkpoint:** `2522d0abe3d2603502d6501afe6b51e81fa3b7d0` (`feat(muse): add isolated content generation PoC`) đã push lên `origin/codex/mvp-development`; remote SHA khớp local.
- **Trạng thái:** source PoC và local acceptance đã sẵn sàng cho external test có operator approval. Tunnel chưa bật; WF05 chưa import/chạy. `scripts/test_mvp_n8n.py` là untracked thay đổi có trước, được giữ nguyên.

# Muse Integration — Phase B preparation (2026-12-04)

- **Git/source:** Phase B preparation commit `def40e5e4ff8a315e427106f022e68cb9aef742c` đã push lên `origin/codex/mvp-development`; local/remote SHA khớp. Không thay đổi WF01–WF04 runtime.
- **Isolated runtime:** thêm `infrastructure/compose.muse-poc-test.yaml` với MongoDB/media/n8n volumes và internal network riêng. Backend/Mongo không publish host ports; n8n/gateway loopback only. Compose config kiểm tra trong bộ nhớ PASS; chưa tạo/recreate container.
- **Secrets:** chạy `scripts/prepare_muse_poc_test_env.sh`; token 256-bit, raw token file riêng 0600, Backend chỉ nhận SHA-256; `.env` và token hash-match/mode checks PASS. Secret files bị gitignore và không được commit/in ra output.
- **Tunnel:** `cloudflared` không cài. Quick Tunnel có thể dùng miễn phí cho test nếu operator phê duyệt; gateway test duy nhất là đích `127.0.0.1:13002`. Chưa cài/bật tunnel.
- **Muse capabilities:** Meta public Connector Guidelines yêu cầu submit/review; secure arbitrary custom API credential và multipart file upload trong tài khoản hiện tại chưa được chứng minh. Trạng thái connector auth/upload BLOCKED/UNKNOWN.
- **Media acceptance:** upload MP4 source chỉ check `ftyp`; playable video chưa xác thực. Phase B yêu cầu ffprobe + full decode trong isolated Backend (Dockerfile cài ffmpeg/ffprobe).
- **Runtime:** Docker inventory bị chặn bởi quyền `/var/run/docker.sock`; container/health/image/mount hiện thời NOT VERIFIED. Operator cần chạy lệnh read-only để tiếp tục.
- **Test status:** secret helper syntax, permissions/hash, isolated Compose config PASS; Muse B1–B5, n8n runtime, cloud tunnel và publishing NOT RUN. Workflow WF05 vẫn inactive export; đã gỡ credential IDs runtime và bổ sung result/media/error fields.
- **Next:** nhận Docker inventory output, kiểm tra Muse UI/plan có secure custom HTTP connector + multipart không; chỉ sau operator approval mới khởi chạy isolated core services, rồi lần lượt n8n/gateway. Không tạo Muse schedule trong Phase B prep.

# Muse Phase B — network fix (2026-12-04)

- **Operator-confirmed incident:** isolated MongoDB lúc đầu exit 48 `Address already in use`; initialization hoàn tất, một manual restart khôi phục MongoDB và Backend Healthy. Root cause chưa xác lập.
- **Operator-confirmed Gateway symptom:** configured loopback binding 13002→13001 nhưng runtime binding null; localhost request refused. Hypothesis: một network internal-only không hỗ trợ port publication hiệu quả; chưa khẳng định cho tới runtime recreate/verify.
- **Source fix:** thêm bridge `muse_poc_access` không internal; MongoDB/Backend chỉ ở `muse_poc_test` internal; Gateway/n8n dual-homed. Host bindings configurable và loopback-only; Backend/MongoDB vẫn không publish. Gateway source bind `0.0.0.0` trong container.
- **Git:** source/test/docs commit `a691ccda7a56cdd6263af14bc235c21a4ed52192` đã push tới `origin/codex/mvp-development`; remote SHA khớp tại lúc xác minh.
- **Security:** auth, feature flag, route allowlist, hardening, volumes và secret handling giữ nguyên. Không bật n8n/tunnel.
- **Muse-reported:** personal custom HTTP connectors, secure Bearer credentials, authenticated JSON POST; multipart và cron credential reuse chưa verify; hostname đăng ký giới hạn theo operator report.
- **Tests:** Compose two-network/ports/volumes/security static test 1/1 PASS; gateway allowlist test 1/1 PASS (bao gồm publish paths bị 404); Muse auth integration trên MongoDB fixture 7/7 PASS, thiếu/sai Bearer bị 401. Runtime PASS không suy ra từ static tests.
- **Next:** operator chạy duy nhất lệnh recreate gateway `--no-deps --force-recreate`; cung cấp state/binding/loopback HTTP result để xác minh. Không động tới Backend/MongoDB hay production stacks.

## Session 1 — video PoC và repository audit (2026-12-24)

### C6.5–C6.7 — video PoC

- **C6.5 PASS:** FFmpeg tạo chuyển động zoompan mượt, H.264/AAC, 1080x1920, 30fps.
- **C6.6 PASS:** ba cảnh có zoom in/out và pan, nối bằng hai crossfade 0.5 giây. Cả ba cảnh dùng cùng một ảnh nguồn; ảnh AI riêng cho từng cảnh chưa được kiểm chứng.
- **C6.7 PASS:** Gemini 3.8 Flash TTS tạo lời đọc tiếng Việt sạch, giọng Kore, một request, thời lượng 15.811667 giây.
- ASR dùng Faster Whisper multilingual base, CPU INT8, bốn threads. Đã giải mã bằng FFmpeg thành NumPy float32 16kHz để tránh lỗi tương thích PyAV quan sát được. Phiên bản đã thử: faster-whisper 1.2.1, av 19.1.0, numpy 2.5.5, ctranslate2 4.9.4. ASR mất 1.32 giây, peak RSS khoảng 400 MiB.
- Alignment transcript đạt 90.32% trên 62 tokens: sáu substitution, không insertion/deletion. Giữ nguyên văn bản narration gốc và dùng timestamp ASR. ASS: 1080x1920, DejaVu Sans Bold, size 60, margins L90/R150/V470.
- MP4 cuối: H.264/AAC, 1080x1920, 30fps, 15.812 giây, 5,879,110 bytes. Manual visual acceptance 7/7 PASS. Artefact và PoC ở `~/sma-c67-test/`, không đưa media, model weights hay môi trường Python vào repository.
- **Chưa xác minh:** ảnh AI khác nhau cho từng cảnh, tích hợp trong container và mức dùng tài nguyên VPS.

### C7.1 — repository audit

- **Source evidence:** repository có luồng bài, review/medical verification, lịch, knowledge, media/video và dashboard; Backend sở hữu eligibility/claim, publishing mặc định có SIMULATION gate. Đây là kết luận từ source đã audit, không chứng minh runtime đang chạy phiên bản đó.
- **Workflow export evidence:** WF01–WF05 có export trong repository; WF03 export đã được rà cho guard SIMULATION và WF05 Muse vẫn inactive export. Export không chứng minh workflow runtime, credential mapping hay trạng thái activation hiện tại.
- **Fixture evidence:** các regression và E2E cô lập đã nêu trong các checkpoint trước kiểm tra MongoDB/n8n/provider stub, trong đó có WF01/WF04 và WF03 SIMULATION. Fixture PASS không chứng minh production hoặc deployment runtime.
- **Runtime evidence:** Docker services được operator báo là đang chạy; đây là báo cáo operator, không phải xác minh độc lập. Không có runtime Docker/workflow mới được kiểm tra ở Session 1. WF02 E2E vẫn BLOCKED tại form-waiting như checkpoint trước; VPS, container integration và live publishing chưa nghiệm thu.
- Codex sandbox loopback failure được xử lý bằng Ubuntu AppArmor Bubblewrap profile. Global user namespace restriction vẫn bật.

### Phạm vi MVP và checkpoint tiếp theo

Ngân sách MVP giữ nguyên 20 giờ: bốn session, mỗi session năm giờ. Chính xác hai đầu ra: (1) một bài viết kèm ảnh AI; (2) một video dọc ngắn. Không có đầu ra riêng dạng văn bản.

- Session 1: video PoC và repository audit — hoàn tất theo checkpoint này.
- Session 2: Gemini Standard/Advanced, RAG tối thiểu dựa MongoDB, Cloudflare FLUX, tích hợp bài viết với ảnh.
- Session 3: tích hợp video dọc ba cảnh, TTS, Whisper, ASS, FFmpeg; E2E cô lập n8n WF01–WF04.
- Session 4: thử triển khai VPS, bảo mật, backup, acceptance tests và demo.

Publishing vẫn simulation-only. Giữ medical verification, editorial review và media review là ba quyết định riêng; không bịa verification, citation hay trạng thái PUBLISHED. Giữ bản ghi publishing chưa rõ kết quả để reconciliation. Muse tiếp tục deferred. `scripts/test_mvp_n8n.py` được giữ nguyên, không chạy; SHA-256 `9e3b80cc89437b32fe8150929c509113b33900489e49f5dfa1737cd8ee9a3f5f`. Không sửa source, workflow export, Docker config hay database; không gọi AI API ngoài; không commit/push.

## Session 2 — article with AI-generated image (S2.5.2–S2.5.4)

- **Implementation:** guarded `POST /api/contents/generate-article` accepts validated topic, tier, bounded instructions/visual description and up to three selected knowledge IDs. With no IDs it uses verified MongoDB semantic retrieval at `topK=3`; no relevant verified records blocks the request before Gemini/FLUX calls. Gemini receives summaries and provenance under grounding/safety instructions, then exactly one FLUX image is generated. Existing `ContentsService.create` rechecks verified knowledge revisions before persisting the single article-with-image record.
- **Persistence/review:** image bytes are written with restricted file mode beneath `MEDIA_ROOT/articles`; guarded image endpoint serves the artifact. Content stores image storage key/MIME/dimensions and text/image provider metadata including available token usage. Generated content stays pending editorial review; generation assigns no medical approval or verification. Existing text-only generation product was not added.
- **S2.5 completion:** stores image byte size, dimensions, SHA-256, relative server-generated key, provider/model and generation timestamp; grounding stores selected IDs/revisions/source URLs and semantic similarity when retrieval supplies it. Buffers/base64 stay out of MongoDB. Unique mode-0600 temporary files are linked atomically into a mode-0700 articles directory after symlink/path checks. Image reads verify regular-file status, byte count and SHA-256 before returning. Definitive pre-write/validation/duplicate rejection cleans the file; unknown network/write-concern outcomes retain it.
- **Review/publishing binding:** image identity and grounding metadata extend `contentRevision`; legacy records with these optional fields absent keep the original fingerprint. Atomic snapshot filters now include image and generation metadata. Malformed generated image metadata blocks publishing eligibility; changed image checksums invalidate earlier medical verification. Generated records explicitly remain `PENDING_REVIEW` with human review required and no AI/human medical approval.
- **Provider hardening:** Gemini timeout covers headers and JSON body; runtime tier/model/timeout validation, safe HTTP status and normalized network errors, blocked/unsuccessful/incomplete output handling added without retry/fallback. FLUX keeps 10 MiB limit and adds 16-megapixel limit; malformed JPEG scan boundaries are rejected. Structural checks are not full image decoding. Image prompt now requests documentary photography and natural anatomy/posture with plain clothing.
- **Threshold:** retrieval tests apply configurable thresholds 0.60 and 0.55 to observed PoC scores 0.7428, 0.5782, 0.5465. This illustrates boundary behavior and does not establish an optimal production threshold.
- **Verification:** full backend Jest PASS: 10 suites passed, 1 skipped; 66 passed, 28 skipped. Backend build PASS. Lint exit 0; remaining warnings are three pre-existing warnings in WF03 fixture/test. `git diff --check` PASS. `scripts/test_mvp_n8n.py` SHA-256 still matches `9e3b80cc89437b32fe8150929c509113b33900489e49f5dfa1737cd8ee9a3f5f`. No live provider, runtime database, n8n, deployment or publishing call was made; production threshold, runtime storage behavior and live image quality remain outside fixture evidence.
- **Git:** worktree changes are uncommitted; preserve existing S2.2–S2.4 changes and pre-existing untracked `scripts/test_mvp_n8n.py`. HEAD remains `683a6fa`; no commit/push.

## Session 2 — Frontend article integration (S2.5.5)

- **Generator:** `/generator` now requests one article-with-image from `POST /api/contents/generate-article`, defaulting to Standard. It supports Advanced without automatic fallback, automatic RAG or up to three selected verified knowledge IDs, optional instructions and visual description. It presents pending-review status, generated article/image, provider models and grounding sources; it differentiates source checking from medical approval and warns against resubmitting after an uncertain connection failure.
- **Proxy/UI:** mutations use the existing authenticated `/api/backend` proxy and server-only `INTERNAL_API_KEY` injection. New `/api/articles/:id/image` route validates admin session, Mongo ID and JPEG/PNG MIME before streaming bytes with private/no-store and nosniff headers. Posts table and detail show previews; legacy no-image posts and image load failures have explicit fallbacks. Existing editorial/medical review actions and video routes remain intact.
- **Contracts:** added optional typed generated image and provenance metadata while leaving legacy `ContentItem` fields compatible. Frontend does not use the backend absolute URL and constructs its same-origin protected image route from the content ID.
- **Validation:** frontend production build PASS; `npm run lint` PASS; `node --test test/*.test.cjs` PASS (2 tests, 0 skipped). Build initially failed in Next's TypeScript CLI configuration parsing; setting `experimental.useTypeScriptCli: false` selected the installed TypeScript API and build passed. No live provider, runtime database, Docker, n8n or publishing activity.
- **Git/integrity:** script SHA-256 remains `9e3b80cc89437b32fe8150929c509113b33900489e49f5dfa1737cd8ee9a3f5f`; `git diff --check` PASS. All source/docs are uncommitted; no commit/push.

## Session 2 — runtime quality follow-up (S2.5.6)

- **Root causes confirmed in code:** Gemini 503 fell through to generic `HTTP_ERROR` with no safe application mapping. RAG retrieval queried only verified, current-model/current-revision indexed rows but collapsed empty corpus and threshold misses into generic conflicts. `KnowledgeController` already had guarded `POST /api/knowledge/:id/index`, while `/knowledge` UI exposed neither status nor the action. Gemini output schema contained only title/topic/body, and the FLUX prompt used generic title/topic wording, so article subject specifics (including food) were not carried as structured visual direction. Frontend displayed raw API errors using `text-destructive`, which lacked sufficient contrast in dark mode.
- **Fixes:** mapped Gemini 503/429/timeout/auth/config/output/network failures to stable HTTP status + safe `code` + Vietnamese message; kept one selected tier and no retry/fallback. Retrieval distinguishes no verified records, no index, no dimension match and no relevant results without changing configured threshold. Knowledge list returns only safe index metadata (state/model/dimensions/time/revision); the existing auth-guarded index route is now exposed in UI. Generation now asks in one Gemini response for Vietnamese original article plus English grounded `imagePrompt`; FLUX gets that prompt and a topic-consistent preference, with food-specific visual direction and no semantic verification claim. Output shorter than the safety floor or strongly copying a source summary returns 422 before image generation or persistence. Dark-mode error colors and duplicate-submit lock retained.
- **Regression evidence:** backend Jest PASS, 10 suites passed/1 skipped, 74 passed/28 skipped; backend build PASS; backend lint PASS (three existing WF03 fixture/test warnings). Frontend tests PASS (2 files, 0 skipped), production build PASS, ESLint PASS. `git diff --check` PASS. `scripts/test_mvp_n8n.py` remains unchanged at SHA-256 `9e3b80cc89437b32fe8150929c509113b33900489e49f5dfa1737cd8ee9a3f5f`.
- **Runtime and remaining limits:** no live AI requests, Docker/MongoDB changes, workflow action, publication or approval occurred. Gemini upstream availability is not fixed or claimed fixed. Image-topic quality is prompt grounding only; no automated semantic image check exists. Current 70-word floor guards obviously inadequate output; 150–250 words remains a supported-evidence target, not a forced minimum. Exact runtime acceptance steps are recorded in TEST_PLAN.md and remain NOT RUN.
- **Git:** preserved prior uncommitted Session 2 implementation and `scripts/test_mvp_n8n.py`; no commit/push.

## Session 2 — originality validator follow-up

- **Implementation:** replaced unique-word overlap rejection with Unicode-aware Vietnamese normalization and contiguous sequence checks. The validator returns `wordCount`, `longestCopiedSequence`, `ngramOverlapRatio`, and `rejectionReason`; rejection logs contain only those numeric/status diagnostics and a fixed event name. Short output and excessive copying have separate Vietnamese 422 messages. Validation remains before image generation and persistence.
- **Thresholds:** reject under 70 words, a verbatim run of at least 18 words, or at least 35% overlap of unique source 5-grams with at least 12 matching 5-grams. This is a textual heuristic, not semantic plagiarism or medical verification; details and limitations are in TEST_PLAN.md.
- **Regression evidence:** backend `npm test -- --runInBand` PASS (10 suites passed, 1 skipped; 79 passed, 28 skipped); `npm run build` PASS; `npm run lint` exit 0 with three existing warnings in WF03 fixture/test files; repository `git diff --check` PASS. Coverage includes terminology reuse PASS, verbatim copy REJECT, copied paragraph plus filler REJECT, under-70-word REJECT, Vietnamese Unicode normalization, diagnostics and no image/persistence on rejection.
- **Scope:** no live AI request, RAG threshold/model change, runtime service/data change, publish/approval change, commit, or push. `scripts/test_mvp_n8n.py` is preserved.

## Session 2 — runtime acceptance closeout

- **Accepted path:** Session 2 MVP article path is accepted with the limitations below. Gemini Standard `gemini-3.5-flash-lite` live article generation PASS. Cloudflare FLUX.1 Schnell live image generation PASS. A Standard article and relevant food illustration were generated successfully through the frontend. Earlier irrelevant-image and near-copy-article issues improved after structured `imagePrompt` and originality validation.
- **Advanced:** Gemini Advanced `gemini-3.8-flash` BLOCKED: a previous request returned HTTP 503 and the latest request timed out. Do not treat this as PASS. No automatic retry or fallback is configured; exact upstream root cause remains unconfirmed. No new article was created after the Advanced timeout.
- **RAG:** `gemini-embedding-2`, 3072 dimensions, runtime MongoDB indexing PASS. Runtime confirmed threshold `0.75`. Retrieval checks PASS: nutrition `0.8527546525`, traditional medicine `0.8730892554`, and unrelated automotive query `NO_RELEVANT_RESULTS`. Corpus contained only two indexed entries. The successful article was generated before the final threshold adjustment; retrieval was retested separately at 0.75, with no claim of new end-to-end generation at that threshold.
- **Originality:** minimum 70 words; reject a consecutive copied sequence of 18 words or more; reject 5-gram overlap of at least 35% with at least 12 matching n-grams. This is a text heuristic only, not medical verification.
- **Regression evidence:** backend tests PASS (10 suites passed, 1 skipped; 79 passed, 28 skipped); backend build PASS; lint exit 0 with three pre-existing warnings. Frontend build, lint and two test files PASS as previously reported. Docker backend and frontend were rebuilt and healthy. These are recorded acceptance results; they were not rerun in this documentation-only closeout.
- **Persistence/review safety:** after backend recreation, user verified all six persistence and review checks. Article, image and body persisted; editorial status is `PENDING_REVIEW`; medical status is not verified. No real publishing occurred during acceptance. WF04 was imported but not activated for testing.
- **Next session:** integrate short video generation and n8n workflows. Keep Advanced blocked pending provider availability/root-cause evidence; do not claim end-to-end generation using the final 0.75 threshold.
- **Documentation closeout:** worktree review, `.env` ignore/untracked status, `.env.example` placeholder/default check, script SHA-256 and `git diff --check` were checked for this task. No runtime or live provider calls were made.
