# Kiểm toán hiện trạng toàn dự án

Ngày kiểm toán: 04/12/2026. Phạm vi: source và tài liệu ở working tree, workflow JSON đã checkout, lịch sử Git và test evidence đã ghi. Không chạy test, không gọi API/runtime, không đọc `.env`, DB, SQLite hoặc credential. Báo cáo này tách **source**, **fixture/stub**, **operator-confirmed runtime** và **runtime độc lập**.

## Tóm tắt điều hành

Đây là MVP Next.js/NestJS/MongoDB/n8n đã triển khai source cho bài viết, review, knowledge CRUD, lịch, dashboard, video local và adapter Buffer. Bằng chứng mạnh nhất của tính năng là Jest/MongoDB fixture, n8n engine cô lập, HTTP provider stub, frontend smoke/browser fixture, build/lint và restore fixture. Không suy rộng các kết quả này thành production runtime.

Ba giới hạn chính với định hướng AI content:

1. WF01 dùng một lần gọi `qwen2.5:3b`, prompt 150–250 từ, ngân sách 500 token, không nghiên cứu web, không dàn ý, không quy trình biên tập nhiều vòng, không kiểm chứng trích dẫn. Đầu ra bài chỉ là `title/topic/body`; đánh giá y khoa tiếp tục dùng cùng model nhỏ và không dựa nguồn.
2. Không có text-to-image hay AI image provider. Renderer video hiện dùng nền màu và typography, không dùng bốn tranh y khoa, storyboard, chuyển cảnh hay zoom; xuất 540×960, không đạt benchmark 1080×1920/30 giây.
3. Có đường Buffer video trong source và test stub, nhưng không có bằng chứng gọi provider thật, quyền channel hoặc video publish thực tế.

Phase 09 chưa đạt nghiệm thu cuối: WF02 waiting form E2E còn BLOCKED; Docker runtime hiện tại chưa được kiểm tra độc lập; WF03 runtime draft được operator xác nhận cập nhật nhưng vẫn unpublished, chưa execute; reviewer y khoa production, VPS và publish thật chưa được nghiệm thu.

## Git và worktree

| Trường | Kết quả |
|---|---|
| Repository URL | `https://github.com/HaNguyen982/social-media-automation.git` |
| Branch | `codex/mvp-development` |
| Local HEAD | `ccf203a92115c5e01772f57d9259009b2ae3ac52` |
| Remote branch HEAD | `ccf203a92115c5e01772f57d9259009b2ae3ac52` tại `origin/codex/mvp-development` |
| Trạng thái tracked files | Sạch trước khi tạo ba báo cáo audit |
| Thay đổi có trước audit | `?? scripts/test_mvp_n8n.py`; harness WF02 chưa hoàn tất, được giữ nguyên và không đưa vào commit audit |

## Kiến trúc hiện tại

```mermaid
flowchart LR
  Browser[Trình duyệt quản trị] -->|HTTPS hoặc localhost, admin cookie| Next[Next.js App Router]
  Next -->|server proxy, x-api-key| Nest[NestJS API]
  Next -->|server-to-server webhook + shared secret| N8n[n8n]
  N8n -->|HTTP nội bộ + service credential| Nest
  N8n -->|Ollama HTTP trên host gateway| Ollama[Ollama qwen2.5:3b]
  N8n -->|text publishing GraphQL| Buffer[Buffer API]
  Nest -->|Mongoose| Mongo[(MongoDB)]
  Nest -->|eSpeak NG + FFmpeg process| Media[(Media volume)]
  Nest -->|Tus upload + GraphQL cho video| Buffer
  Buffer --> Facebook[Facebook Page]
```

```mermaid
flowchart TB
  subgraph Host[Ubuntu host]
    Ollama[Ollama :11434, ngoài Compose]
    subgraph Compose[Compose social-media-automation-laptop]
      subgraph AppNet[app network]
        Frontend[Next.js :3000]
        Backend[NestJS :3000]
        N8N[n8n :5678]
      end
      subgraph DataNet[data internal network]
        Mongo[(MongoDB :27017)]
      end
      MediaVol[(media_data)]
      MongoVol[(mongodb_data)]
      N8NVol[(n8n_data)]
    end
  end
  Frontend --> Backend
  Frontend --> N8N
  N8N --> Backend
  N8N --> Ollama
  Backend --> Ollama
  Backend --> Mongo
  Backend --> MediaVol
  Mongo --- MongoVol
  N8N --- N8NVol
```

### Triển khai Compose theo cấu hình source

`infrastructure/compose.yaml` khai báo project `social-media-automation-laptop`: frontend, backend, mongodb, n8n. Backend/frontend được build từ source, MongoDB là `mongo:7.0`, n8n là `docker.n8n.io/n8nio/n8n:2.46.7`. MongoDB và n8n có named volumes `mongodb_data`, `n8n_data`; video dùng `media_data`. Hai Docker network: `app` và `data` (data là internal). Frontend port bind loopback 13000 mặc định; n8n port loopback 15678; backend/MongoDB không publish host port theo compose laptop. Caddy/VPS là overlay riêng.

Ollama không nằm trong Compose laptop; Backend/n8n truy cập host qua `host.docker.internal`. Buffer config lấy từ biến môi trường Backend. Compose source cho biết cấu hình mong muốn, không chứng minh trạng thái container hiện tại.

### Ranh giới xác thực

- Frontend dùng `ADMIN_SECRET` để ký HMAC cookie `admin_session`, hạn 24 giờ, role duy nhất `admin`; không có user directory, RBAC nhiều vai trò hay session revocation store trong code được rà.
- Proxy Next bảo vệ các trang admin, mutating API yêu cầu admin session và kiểm tra Origin/Referer cho cookie session. Internal API key được gắn server-side.
- Nest `InternalApiKeyGuard` dùng timing-safe compare. Nhiều read API Contents không gắn guard tại controller; mạng app hiện cho phép n8n/Frontend/Backend giao tiếp. `GET knowledge`, schedules, media và publishing history được guard.
- Medical reviewer được cấu hình qua một ID và hash khóa, danh tính do Backend gắn từ config; chưa có registry/chức danh/chứng chỉ nhiều reviewer. Thiếu cấu hình thì verification trả unavailable. Production reviewer chưa được provision.
- WF02 form có Basic Auth trong export; fixture xác nhận unauthenticated start trả 401.

### Luồng nội dung và publish

```mermaid
stateDiagram-v2
  [*] --> PENDING_REVIEW: WF01 tạo nội dung
  PENDING_REVIEW --> APPROVED: editorial approve
  PENDING_REVIEW --> REJECTED: editorial reject
  APPROVED --> PUBLISHING: Backend eligibility + atomic claim
  PUBLISHING --> PUBLISHED: callback có bằng chứng provider
  PUBLISHING --> NEEDS_MANUAL_REVIEW: provider outcome chưa rõ
  APPROVED --> APPROVED: SIMULATION log, không đổi trạng thái publish
```

AI assessment, editorial review và qualified medical verification tách biệt trong schema. Eligibility do Backend tính theo fingerprint/revision, reviewer evidence, trạng thái review, duplicate fields và reconciliation. Article scheduling chỉ ghi `SIMULATED` cho lịch xuất bản; dispatch lịch tạo gọi WF01 và job response có thể là uncertain. Video có review revision riêng. Video LIVE code gọi Buffer sau content claim, còn runtime/provider chưa xác minh.

## Phase-by-phase audit

| Phase | Mục tiêu ban đầu | Đã có theo source/evidence | Chưa hoàn tất / blocker | Trạng thái acceptance |
|---|---|---|---|---|
| 00 | Audit repository, traceability, kiến trúc và kế hoạch ngày | Audit Markdown, requirements, architecture, test plan, progress được tạo; user đã chấp nhận scope Phase 00 | Không phải implementation phase | **VERIFIED** (audit deliverables được chấp nhận; runtime giới hạn như ghi trong biên bản) |
| 01–02 | Không có phase riêng trong MASTER_PLAN hiện checkout | Git có các commit khởi tạo/tích hợp cũ; không có acceptance scope độc lập trong tài liệu baseline | Không thể đánh giá thành phase đã hoàn tất; tránh suy diễn | **NOT_IMPLEMENTED** như phase độc lập/không có tiêu chí nguồn |
| 03 | Editorial review, y khoa riêng, eligibility Backend, claim/reconciliation, UI, WF03 safety | Code Backend/Frontend và tests; 31/31 backend regression gần nhất theo progress, Next build/lint/smoke; WF03 candidate n8n fixture SIMULATION | WF02 form E2E chưa pass; reviewer y khoa production chưa có; runtime LIVE chưa thử | **PARTIAL** |
| 03.1 | Đồng bộ runtime guarded, duy trì unpublished, xác minh candidate | Operator xác nhận PUT HTTP 200, revision `7b905ba6-e39a-4c8b-a113-0250e17a4f68`, khớp candidate và unpublished; fixture engine độc lập PASS | Chưa GET xác minh độc lập trong audit, chưa runtime execute/publish/activate | **SIMULATION_ONLY** (draft update là operator-confirmed; runtime execution chưa verified) |
| 04 | Lịch bền, tick chống trùng, Calendar, eligibility | Scheduling API/schema, due-job claim, WF04 export; fixture E2E tạo draft một lần, chặn medical, lịch eligible chỉ SIMULATION sau nhiều tick | WF04 export `active:false`; runtime credential/activation/tick không được xác nhận | **SIMULATION_ONLY** |
| 05 | Knowledge CRUD, nguồn, Đông/Tây y, context trong AI | Schema/API CRUD, revision/source verification marker, query/filter; WF01 phase05 fixture giữ provenance | Không ingestion hay external source validation; runtime data population không xác minh; không phải semantic RAG | **PARTIAL** |
| 06 | Script, TTS, visual được phép, subtitle, FFmpeg, review, media | Ollama optional script; eSpeak NG, FFmpeg template, SRT, local media, review; buffer adapter video và stub tests | Không AI images/storyboard/scene/transitions; 540×960; Buffer live unavailable/unverified | **PARTIAL** |
| 07 | Dashboard, Posts, Calendar, Knowledge, Media, Logs, workflow/status/settings | Next pages/API integration, real backend calls, smoke/browser fixtures; mock content gated by explicit env | Accounts/workflow/settings là status read-only tối giản; actual deployment evidence hiện chủ yếu operator-reported | **IMPLEMENTED_NOT_VERIFIED** |
| 08 | Compose/VPS/HTTPS, backup/restore, resources | Compose/VPS Caddy, health, media volume, templates; Mongo restore fixture và SQLite fixture integrity | Docker daemon hiện không đọc độc lập; VPS/domain/TLS/production restore chưa có | **BLOCKED** (VPS thật), source prep đã có |
| 09 | End-to-end, security, regressions, demo/handover | Fixture WF01/WF03/WF04, Backend/Frontend smoke/build, TTS/FFmpeg, provider stubs; docs demo/acceptance | WF02 BLOCKED, runtime workflow/deploy independent verification thiếu; live publish/VPS blocked | **BLOCKED** |

Phase reports trong repo: [Phase 00](PHASE_00_AUDIT.md), [Phase 03](PHASE_03_REPORT.md), [Phase 03.1 deployment](PHASE_03_1_DEPLOYMENT.md), [workflow sync](PHASE_03_1_WORKFLOW_SYNC.md), [Phase 05](PHASE_05_KNOWLEDGE.md), [Phase 08](PHASE_08_DEPLOYMENT.md), [Phase 09 acceptance](PHASE_09_ACCEPTANCE.md). Không có report riêng cho Phase 04/06/07; kết quả được ghi trong PROGRESS/TEST_PLAN/Git checkpoints.

## Runtime và workflow — mức bằng chứng

- **Operator-confirmed**: image Backend/Frontend từng rebuild, Backend Healthy, Frontend localhost:13000, Health/Contents HTTP 200, 16 contents có `publishingEligibility`/`contentRevision`, giao diện phân biệt AI/editorial/medical; pending execution bằng 0 trước lần deploy đã báo cáo. Đây không phải kiểm tra độc lập trong lượt audit.
- **Operator-confirmed n8n inventory (mốc cũ)**: WF01 ID `kiuN7V4G2ajyIsqY`, WF02 `lvcEjxZtw2D4fA2Q`, WF03 `sb3fWNQ16evIvHbv`; WF01/WF02 active ở snapshot đã báo cáo. Draft WF03 revision mới ở trên vẫn unpublished. Không truy vấn API/runtime trong audit.
- **Export/runtime WF03 discrepancy**: repository file `n8n_workflow/WF03-Dynamic-Fanpage-Publishing.json` vẫn nối output LIVE của `Check Publishing Mode` tới claim → Buffer → published callback; tĩnh có thể đi tới cả hai mode. Candidate SIMULATION-only đã tạo riêng trong `/tmp` và operator xác nhận draft runtime khớp candidate, nhưng repository export không được tự import để ghi đè runtime. Đây là sai khác có ý nghĩa: source export chưa là bản SIMULATION-only được duyệt. Runtime GET độc lập trong audit không thực hiện.
- **Independent fixture**: WF01 Phase05 Ollama stub + Backend/MongoDB fixture; WF03 candidate trên n8n/SQLite fixture; WF04 schedule end-to-end fixture. Đây không phải deployed runtime.
- **Chưa xác minh**: workflow WF04 runtime; exports có khớp phiên bản đang chạy; production DB/knowledge/media counts; image IDs/container health hiện tại; VPS; Buffer/Facebook thật.

## Test evidence và blockers

Không chạy test trong audit. Evidence hiện có theo `PROGRESS.md`/`TEST_PLAN.md`: Backend 4 suite, 31/31 PASS với fixture Mongo/TTS/FFmpeg/DB tools/WF03; Nest build và lint exit 0 với 3 warning đã biết; Frontend ESLint và TypeScript PASS; Next build và loopback/Chrome smoke PASS; tests workflow candidate, WF01 và WF04 trên n8n fixture PASS; Buffer video chỉ provider stub. Không có cơ sở gắn các kết quả ấy cho runtime hiện tại.

**WF02 targeted diagnostic trước audit:** Basic Auth start GET 401 khi thiếu auth và 200 khi có auth; content POST 200; GET waiting URL timeout 15 giây, không status/redirect. SQLite fixture có execution `waiting`, `finished=0`, waitTill ở năm 3000. Chưa gửi approve/reject. BLOCKED.

**WF03:** Không lặp PUT. Draft cập nhật theo báo cáo operator; unpublished. Candidate SIMULATION chạy fixture, không provider. Live publishing chưa xác minh.

**Reviewer:** chưa có người đủ thẩm quyền được provision; không có qualified medical verification production.

**Deployment:** compose source và rollback procedures có; VPS/public HTTPS NOT READY do không có domain/host/access evidence. Laptop Docker inventory hiện NOT VERIFIED độc lập.

## Nợ kỹ thuật và sai lệch tài liệu

- `REQUIREMENTS.md`, `TEST_PLAN.md` còn mốc line WF02 cũ `scripts/test_mvp_n8n.py:249`; harness đang sửa trong worktree chưa commit có request quanh 295. Tài liệu phase mới hơn mô tả status/blocker; ba audit report này ghi nhận phiên bản hiện tại.
- `n8n_workflow/phase05/WF01-CreateAutomatic.json` là export tích hợp knowledge riêng, còn export gốc WF01 vẫn tồn tại. Runtime enablement của knowledge được điều khiển env và chưa được xác minh ở deployment.
- Export WF04 chỉ có 2 node; đây là workflow lịch dispatch, không phải một trong ba workflow baseline 12 node. Không tính WF04 để thay thế WF01/WF02/WF03.
- Root README ngắn và chưa nêu giới hạn chất lượng AI, không có image generation, SIMULATION-only, WF02 blocker hoặc phân biệt fixture/runtime; trang bàn giao Phase09 mới hơn.
- Tạo bài dựa vào n8n export, không có LLM provider abstraction phía Backend; cấu hình/model không nhất quán (WF01 hardcode model; video model configurable).
- Knowledge “verify sources” đánh dấu thời điểm/revision do người dùng thao tác; backend không tải URL, đánh giá uy tín hoặc xác thực nội dung nguồn.
- Renderer serial và khóa đồng thời process-local (`private rendering`), không phải distributed lock; file artifacts cục bộ trên volume.
- Dashboard trend dùng mẫu 7 ngày tính từ records có trong danh sách `contents` API (giới hạn 100), không phải query aggregate đầy đủ; cần hiểu giới hạn KPI.
- Feature `media/:id/publish` có API service thực hiện Buffer, song generic Frontend proxy đưa mọi path kết thúc `publish` vào `SENSITIVE_ENDPOINTS`; trang Media gọi endpoint này qua generic `mvpApi`. Source cho thấy khả năng xung đột dẫn đến proxy 403; chưa kiểm thử runtime. Đây là defect audit, không sửa trong lượt này.

## Ưu tiên nếu owner chọn tiếp tục

1. **P0 — chất lượng nội dung có căn cứ:** xác định rubric, đầu ra có cấu trúc, dàn ý → draft → editorial refinement, tăng context/source coverage có provenance; kiểm thử chất lượng tiếng Việt bằng bộ fixture có reviewer, không cho model tự dựng citation.
2. **P0 — chốt Phase09 gate:** sửa/điều tra riêng WF02 form ở fixture rồi PASS cả approve/reject; đo runtime sau maintenance window; giữ WF03 unpublished/SIMULATION. Provision reviewer thật chỉ khi owner xác nhận danh tính/chuyên môn.
3. **P1 — ảnh AI:** chọn provider có API/license/policy rõ, adapter, prompt từ scene, generation/retry/storage/metadata/review; không gắn ảnh y khoa sai nguồn.
4. **P1 — tiến gần benchmark video:** storyboard/scene JSON, ảnh authorized, TTS giọng tự nhiên tiếng Việt, đồng bộ subtitles, 1080×1920, zoom/crossfade, 30 giây configurable, preview/review; đo render latency và file.
5. **P1 — providers:** interfaces/config cho LLM, embeddings, image, TTS, video rendering; provider-specific integration test và fallback rõ ràng. Embedding/RAG chỉ thêm nếu có corpus và đánh giá retrieval.
6. **P2 — vận hành:** multi-reviewer RBAC/provenance, media lifecycle and cleanup, distributed render queue/lock, lịch đa múi giờ và dashboards aggregate. Không triển khai trước khi MVP core được chọn.
