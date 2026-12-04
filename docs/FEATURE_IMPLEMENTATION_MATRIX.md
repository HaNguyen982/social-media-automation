# Ma trận chức năng theo source và bằng chứng

Kiểm toán tại HEAD `ccf203a92115c5e01772f57d9259009b2ae3ac52` (remote ref trùng tại thời điểm audit). Ma trận phân biệt source có mặt với runtime đã kiểm thử. Không chạy test hoặc gọi runtime trong lượt này. **VERIFIED** ở đây chỉ dùng khi có kết quả trực tiếp ghi trong evidence đã lưu; phạm vi fixture/runtime luôn ghi rõ.

## Quy ước trạng thái

`VERIFIED` = đã có kết quả thực thi trực tiếp trong phạm vi cụ thể được ghi; `IMPLEMENTED_NOT_VERIFIED` = source có đường chức năng nhưng chưa xác minh ở môi trường đích; `PARTIAL` = mới đạt một phần tiêu chí; `SIMULATION_ONLY` = chỉ chứng minh đường mô phỏng; `NOT_IMPLEMENTED` = không thấy implementation trong repository; `BLOCKED` = cần đầu vào/khắc phục trước nghiệm thu.

## Truy vết baseline và non-functional requirements

| ID | Yêu cầu | Trạng thái | Source/evidence hiện có | Thiếu hoặc gate acceptance |
|---|---|---|---|---|
| F01 | MongoDB tập trung cho content | VERIFIED | Nest Mongoose, Contents API; Phase00 read probe F/E/Backend/Mongo HTTP 200, operator sau đó báo 16 nội dung | Runtime hiện tại chưa được đo lại; không có phân trang content |
| F02 | Knowledge bệnh/chăm sóc và CRUD | IMPLEMENTED_NOT_VERIFIED | `backend/src/knowledge/knowledge.module.ts`, `/api/knowledge`; UI `/knowledge`; Jest Mongo fixture | Knowledge DB đích, số lượng/nguồn sử dụng được chưa xác minh |
| F03 | Phân loại Đông y/Tây y | IMPLEMENTED_NOT_VERIFIED | Enum `EASTERN/WESTERN`, filter API/UI; browser fixture filter PASS | Không có cấu trúc riêng theo chuyên môn/herb/safety; live dataset chưa xác minh |
| F04 | Nguồn y tế đáng tin và truy vết | PARTIAL | 1–5 URL HTTPS, title, revision, verified timestamp; WF01 context provenance fixture | Server không fetch/validate source; no source quality/DOI/claim attribution; marker do người dùng xác nhận |
| F05 | AI viết bài và hỗ trợ medical assessment | IMPLEMENTED_NOT_VERIFIED | WF01 Ollama `qwen2.5:3b`, Parser/Validator/Medical review; WF01 Phase05 n8n fixture + Ollama stub PASS | Runtime Ollama chưa xác minh; output nông, không research/outline/refinement/fact-check |
| F06 | Human editorial review qua UI và n8n form | PARTIAL | `PATCH approve/reject`, Posts UI; WF02 Basic Auth/form export | WF02 targeted waiting GET timeout; approve/reject form E2E chưa xác minh; danh tính editorial không có RBAC cá nhân |
| F07 | Qualified medical verification + publish gate | BLOCKED | Backend reviewer guard, identity server-configured, timestamp/notes/refs/fingerprint; unit/integration regression | Không có reviewer đủ thẩm quyền được provision; không có production verification |
| F08 | Scheduled content generation | IMPLEMENTED_NOT_VERIFIED | `ScheduledJob`, idempotent hash `_id`, tick dispatch WF01; WF04 fixture E2E tạo một draft | WF04 chưa được xác minh/activate trên runtime |
| F09 | Scheduled publishing + Calendar | SIMULATION_ONLY | Calendar API + timezone UTC+7; eligibility/revision checks; WF04 repeated-tick fixture ghi một SIMULATED log, content vẫn APPROVED | Live scheduled publish không được implement (tick mô phỏng); runtime WF04 chưa xác minh |
| F10 | ≥3 workflow độc lập, target ≥12 meaningful nodes mỗi workflow | PARTIAL | Export WF01 14/14 reachable, WF02 13/13, WF03 Dynamic 24/24 (tĩnh); runtime snapshot cũ cho WF01/02 active, WF03 draft unpublished | Không thể chứng minh cả ba workflow hoạt động ở runtime; WF03 inactive/unpublished hiện tại; WF04 export chỉ 2 nodes |
| F11 | APIs, webhooks, callbacks, scheduled jobs | IMPLEMENTED_NOT_VERIFIED | Nest controllers, Next webhook routes, WF01/03/04 exports, callback attempt ID và job tick | Runtime workflow/API integration chưa đồng bộ/xác minh đầy đủ |
| F12 | Frontend dashboard quản trị | IMPLEMENTED_NOT_VERIFIED | Pages + API client/proxy, Playwright/loopback fixture smoke; operator báo UI 16 content | Runtime current status chưa độc lập xác minh; account/workflow/settings chỉ hiển thị trạng thái |
| F13 | Tạo script, TTS, visual, subtitles, render, storage, review | PARTIAL | eSpeak + FFmpeg + SRT/MP4 + local storage + video review revision; fixture render PASS | AI image/visual asset generation và scene pipeline không có; target video benchmark chưa đạt |
| F14 | Video publishing qua provider | IMPLEMENTED_NOT_VERIFIED | `BufferVideoPublisher` Tus/GraphQL + safe outcome reconciliation; provider stub/race tests PASS | Credentials/scope/channel/live response chưa verify; frontend generic proxy có thể block route `media/:id/publish` |
| F15 | Đăng Facebook/Buffer | BLOCKED | Text WF03 export có REAL code path và SIMULATION; README chỉ báo lần đăng trong môi trường cũ | Current WF03 draft unpublished/SIMULATION-only; không có live publish evidence trong môi trường mới; không được activate |
| F16 | Publishing history, monitoring, reconciliation | IMPLEMENTED_NOT_VERIFIED | `PublishingLog`, history filter, Logs page, manual reconciliation fields, callbacks | Runtime history/2 reconciliation records không được truy vấn; metrics/alerting/attempt timeline hạn chế |
| N01 | Ubuntu/Docker Compose, network, services | IMPLEMENTED_NOT_VERIFIED | Compose source, two networks, services/health/volumes; operator báo Docker app deployment PASS | Container/image/volume runtime independent check không có trong audit |
| N02 | VPS deployment | BLOCKED | `compose.vps.yaml`, Caddyfile, runbook | Không có bằng chứng VPS/domain/access/TLS/resources |
| N03 | Central DB backup/restore | PARTIAL | MongoDB fixture namespace restore PASS; user-reported backup archive, n8n backup SQLite integrity earlier | Production restore/recovery drill và media/secret key recovery không được chạy trong audit |
| N04 | Authentication/authorization/security | PARTIAL | HMAC admin cookie, Origin check, internal API key guard, reviewer guard; frontend/browser security fixture | Single admin role, one reviewer credential, no multi-user RBAC; WF02 blocked; some Nest GET controllers rely on internal network rather than guard |
| N05 | Atomic claims, duplicate prevention, reconciliation | IMPLEMENTED_NOT_VERIFIED | Backend atomic claim/callback attempt, concurrent provider stub tests, simulation; schedule unique id | Runtime provider/workflow and uncertain-outcome reconciliation not tested live |
| N06 | Repeatable acceptance/demo/operational handover | BLOCKED | `TEST_PLAN.md`, phase reports, fixture E2E, demo steps | WF02 unresolved; actual workflow/runtime/Docker/VPS gates remain open |

## Backend implementation map

| Domain/module | API/source | Dữ liệu/đặc tính | Đánh giá |
|---|---|---|---|
| Health | `GET /api/health`, `GET /api/health/ready` — `backend/src/health.controller.ts` | process + DB readiness | Health probes đã có evidence fixture và operator report |
| Content | `POST/GET /api/contents`, `GET /:id`, `PATCH /:id/approve`, `/reject`, `/claim-publishing`, `/medical-verification`, `/publish`, `/mark-manual-review` — ContentsController/Service | Content schema: article, AI decision, refs, editorial status, medical verification list, IDs/attempt/reconciliation/publishedAt | Core implemented/tested in isolated Mongo; `findAll` returns all matching records without pagination |
| Knowledge | CRUD `GET/POST/PATCH/DELETE /api/knowledge`, `POST /context`, `PATCH /:id/verify-sources` | title/summary/kind/tradition/sources/revision/sourcesVerifiedAt | Keyword regex + selected verified context; no RAG/vector |
| Schedules | `GET/POST /api/schedules`, `POST /run-due`, `DELETE /:id` | deterministic hashed ID, UTC date, PENDING/RUNNING/terminal status | Unique key + atomic queue claim; scheduled PUBLISH path only simulates |
| Media | `GET/POST /api/media`, `PATCH /:id/review`, `POST /:id/simulate`, `/publish`, `GET /:id/file/:key` | video source revision, lines, file revision/duration, review, provider IDs, reconciliation | Video render/review and provider code; all endpoints guarded with internal key, reviewer guard for review |
| Publishing logs | `POST /api/publishing-logs`, `GET /api/publishing-history?mode=` | content/media ID, mode, status, message, time, optional Facebook ID | Modes/status validation; max 100 latest rows, no advanced filtering/attempt ledger |
| Auth | `InternalApiKeyGuard`, `MedicalReviewerGuard` | service key timing-safe; reviewer key hash and server-configured ID | No server user store/RBAC; production reviewer is blocked |

### API authorization nuance

Next server pages call backend via `serverRequest`; API proxy protects browser reads for content/schedule/knowledge/media/history and requires admin session. Writes require admin session, CSRF Origin when cookie session, plus server-side internal key. Some backend read routes such as Contents are not guarded at Nest method level; deployment relies on no host port and internal Compose network. This should be included in future trust-boundary review, especially if app network membership changes.

## Frontend page audit

| Route/page | Purpose and actual data/API | User actions | Gaps/mock status |
|---|---|---|---|
| `/` Dashboard — `frontend/src/app/page.tsx` | real `/contents`, `/publishing-history`, workflow status via n8n API; charts derived from fetched records | Navigate/refresh, open content actions from RecentPostsCard | No mock in this server page; trend/KPIs use full unpaginated content response. AI approval count wording must not imply clinical clearance |
| `/generator` — `frontend/src/app/generator/page.tsx` | GET `/knowledge`, POST Next `/api/workflows/wf01/trigger` then server-to-server n8n WF01 | Choose topic/title, select up to 3 knowledge entries, submit, inspect acceptance/result | Trigger acceptance does not mean generated article complete; no outline/tone/length controls or regenerate/edit existing article |
| `/posts` — PostsManager | server GET `/contents`, client proxy reload; PATCH approve/reject; Next WF03 trigger after eligibility/revision check | Filter/search, inspect, approve/reject, request publish, inspect medical evidence/reconciliation | WF02 form test blocked. Editorial reviewer identities are not multi-user. Runtime WF03 unpublished means trigger path cannot be assumed usable |
| `/knowledge` | `/knowledge`, query `q/kind/tradition`, POST/PATCH/DELETE and `/:id/verify-sources` | Search/filter, create/edit/delete, mark sources verified | Search is string regex. Verify button records user assertion/time, not source verification by automated authority |
| `/calendar` | schedules + content, `POST /schedules`, `DELETE /schedules/:id` | Create GENERATE/PUBLISH schedule, cancel pending, reload | PUBLISH choice is explicitly simulation; not visual month/week calendar; requires workflow runtime for generation |
| `/media` | `/media`, `/contents`, create/render, reviewer session, review, simulate, publish, file proxy | Render, preview/download MP4/SRT, review revision, simulation, UI exposes real publish confirmation | No image/scene controls. Generic proxy sensitive-path rule may reject `media/:id/publish`; no browser end-to-end publish pass |
| `/accounts` | reads WF03 status/revision via n8n read API | View state, open logs | Not account/channel CRUD; Buffer auth is managed outside UI |
| `/workflows` | read n8n workflow IDs/active/revision/node count | View status only | No execute/import/activation/config editor; status can be “unconfigured/unreachable” |
| `/logs` | GET `/publishing-history` + `/contents` | Filter SIMULATION/LIVE; inspect pending reconciliation | Last 100 history, no date/content advanced search or actual callback timeline |
| `/settings` | GET health + server env presence indicators | View connection/config readiness | No editable settings/secret form; does not validate correctness of all provider credentials |
| `/login` | Next auth login route and cookie session | Login/logout | Single administrator secret and role, not organization account management |

Mock assets under `frontend/src/data/mock/` remain. Content service uses `NEXT_PUBLIC_USE_MOCK` only when explicitly true and otherwise does not silently fallback; Compose build arg sets false. Other mock files may be legacy/unreferenced. Runtime binary's build-time arg must still be confirmed for actual deployed image.

## n8n workflow matrix

Workflow JSON exports are source configuration, not proof of runtime activation/version. `active:false` in WF04 source is explicit; WF01/WF02/WF03 static exports do not carry reliable active state in the current files.

| Workflow | Export | Trigger/node count | Responsibilities and dependencies | Runtime/test evidence and gaps |
|---|---|---|---|---|
| WF01 CreateAutomatic | `n8n_workflow/WF01-CreateAutomatic.json` | Schedule + webhook; 14 nodes, 14 reachable | Prepare fixed/received topic → Ollama article → parse/validate → Ollama medical review → route to waiting human review → Backend save. Phase05 copy adds selected verified knowledge provenance. | Phase05 n8n fixture with Ollama stub + Mongo fixture PASS; runtime export/deployment parity not independently rechecked. Article quality pipeline remains shallow. |
| WF02 Human Review | `n8n_workflow/WF02-Human-Review.json` | Basic-auth form trigger; 13 nodes, 13 reachable | Select content ID → GET Backend → ensure pending → display article and AI review → APPROVE/REJECT → Backend endpoint. Does not perform qualified medical verification. | Targeted fixture: unauth start 401, auth start 200, content POST 200; waiting GET timeout; execution SQLite state `waiting`. Approval and rejection E2E not verified. Runtime previously operator-reported active; no current read in audit. |
| WF03 Dynamic Publishing | `n8n_workflow/WF03-Dynamic-Fanpage-Publishing.json` | authenticated webhook; 24 nodes; committed export has LIVE and SIMULATION edges reachable | validate content/revision/eligibility → source export branches to atomic claim/Buffer/callback or simulation/log. Separate approved `/tmp` candidate cuts the LIVE edge; static/engine fixture verifies zero claim/provider/published callback even if request asks LIVE. | Operator confirms runtime draft updated HTTP 200, rev `7b905ba6-e39a-4c8b-a113-0250e17a4f68`, unpublished, matching candidate. No runtime execute/publish/activation. Exported repository JSON remains LIVE-capable and must not be blindly synchronized/imported. Runtime candidate not independently GET-fetched in this audit. |
| WF04 Schedule Tick | `n8n_workflow/WF04-Schedule-Tick.json` | Every minute; 2 nodes | n8n schedule trigger POST `/api/schedules/run-due` via service credential; backend owns job claim/eligibility | Trigger-only and full fixture E2E PASS; export inactive; runtime import, credential and active state not verified. |
| Legacy WF03 automatic | `n8n_workflow/WF03-Automatic-Fanpage-Publishing.json` | schedule; 20 nodes, 15 reachable | legacy scheduled Buffer graph; host-gateway URLs and older contract | Historical/inactive per prior operator inventory; never activate as substitute. Source is stale relative to Backend claim contract. |
| Legacy WF03 copy | `n8n_workflow/WF03-Automatic-Fanpage-Publishing-copy.json` | schedule + manual; 25 nodes, 23 reachable | older test/REAL/SIMULATION and Buffer branches | Historical/inactive per prior operator inventory; preserve but do not activate. |

### Deployment and acceptance evidence levels

| Check | Status | Evidence class |
|---|---|---|
| Backend/Frontend deployment, health, 16 contents and UI states | IMPLEMENTED_NOT_VERIFIED (independent audit) | Operator-confirmed report from earlier Phase 03.1; not rechecked this audit |
| WF01/WF02 active and IDs at previous inventory | IMPLEMENTED_NOT_VERIFIED (current runtime) | Operator-authenticated n8n snapshot reported earlier; revision not re-fetched during audit |
| WF03 new candidate draft revision/unpublished | SIMULATION_ONLY / operator-confirmed update | Operator terminal evidence; isolated engine test; no runtime workflow execution |
| WF04 active/config/credentials | BLOCKED | No current runtime evidence |
| Database and n8n production data integrity | BLOCKED/NOT VERIFIED | No production DB/SQLite access in audit |
| Buffer/Facebook text or video publishing | BLOCKED | No real API call by policy; previous README report is from earlier environment |
| VPS HTTPS and recovery | BLOCKED | No VPS/domain/access proof |
| WF02 approve/reject form | BLOCKED | Waiting GET timeout after authenticated start and selection |

## Test/evidence register

No tests were run by this read-only audit. Prior repository evidence says:

- Backend Jest: latest full fixture run 4 suites, 31/31 PASS with isolated MongoDB, TTS/FFmpeg, DB tools and WF03 candidate; lint exit 0 with three warnings; Nest build PASS.
- Frontend ESLint and `tsc --noEmit` PASS; Next production build in temp PASS; loopback API smoke/browser checks (including Calendar persistence, Knowledge filters) PASS.
- WF01 knowledge E2E, WF03 candidate engine simulation, WF04 schedule E2E PASS on isolated n8n/SQLite/Backend/Mongo/provider stubs.
- Buffer video Tus/GraphQL behavior: provider stub PASS; no live Buffer/Facebook.
- WF02 form waiting URL: BLOCKED; approve and reject not run.
- Docker/VPS runtime tests: not run by this audit. Operator reported a prior Backend/Frontend deployment and health/content evidence; distinguish from independent verification.

## Next-direction decisions for owner

1. Choose article product: short social captions, long educational article, or both. Define target length and audience separately.
2. Define evidence/source policy (allowlisted institutions, citation display granularity, retention and human source review).
3. Choose whether to keep local qwen for drafting, add stronger local/cloud model, or provider abstraction; establish privacy/data location requirements first.
4. Choose AI-image provider/API and usage/license policy; do not infer a Muse API from user benchmark.
5. Define 30-second vertical video storyboarding, visual source and TTS quality requirements before changing renderer.
6. Decide whether to finish WF02/runtime acceptance first or pause it; current worktree contains an uncommitted WF02 diagnostic harness.
