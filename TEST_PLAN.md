# Kế hoạch kiểm thử và nghiệm thu

## Ngân sách và thứ tự MVP

Ngân sách tổng là **20 giờ**, gồm bốn session, mỗi session năm giờ. MVP có đúng hai đầu ra: (1) một bài viết với ảnh AI; (2) một video dọc ngắn. Không thêm đầu ra riêng chỉ có văn bản.

| Session | Phạm vi | Trạng thái |
| --- | --- | --- |
| 1 | Video PoC và repository audit | Hoàn tất: C6.5, C6.6, C6.7 PASS; C7.1 audit hoàn tất. Bằng chứng và giới hạn ở [PROGRESS.md](PROGRESS.md#session-1--video-poc-và-repository-audit-2026-12-24). |
| 2 | Gemini Standard/Advanced, RAG tối thiểu dùng MongoDB, Cloudflare FLUX, tích hợp bài viết với ảnh | MVP article path accepted with limitations; Advanced BLOCKED (xem Session 2 dưới đây và PROGRESS.md) |
| 3 | Tích hợp video dọc ba cảnh, TTS, Whisper, ASS, FFmpeg; E2E cô lập n8n WF01–WF04 | Chưa chạy |
| 4 | Thử triển khai VPS, bảo mật, backup, acceptance tests và demo | Chưa chạy |

Session 1 dùng các tiêu chí C6.5–C6.7: đầu ra FFmpeg/MP4 đúng codec và thông số, cảnh/chuyển cảnh, TTS, ASR/alignment, phụ đề ASS và kiểm tra hình thủ công. Kết quả đã ghi trong PROGRESS.md; ảnh nguồn giống nhau ở cả ba cảnh, ảnh AI khác nhau, tích hợp container và tài nguyên VPS vẫn chưa xác minh. Docker đang chạy chỉ là báo cáo operator, không được tính là runtime verification độc lập. Publishing simulation-only; medical verification, editorial review và media review vẫn tách biệt. Bản ghi gửi có kết quả không rõ phải giữ để reconciliation. Muse deferred.

## Môi trường và cách ghi kết quả

Unit test dùng mô hình/service giả lập. Integration và E2E dùng MongoDB, n8n, biến môi trường và volume riêng, credential thử hoặc provider stub. Giữ lịch/thực thi tự động ngoài môi trường thử ở trạng thái hiện có. Chạy WF03 SIMULATION sau khi xác nhận mode và đích ghi log. Dùng stub thay HTTP Buffer cho nhánh REAL trong môi trường cô lập để kiểm chứng atomic claim và callback. Chỉ test đăng thật trên Fanpage được cho phép riêng, sau khi các ca chống trùng PASS.

Ghi ID, requirement, build/export, giờ, môi trường, dữ liệu fixture, kết quả PASS/FAIL, thời gian chạy và trace/HTTP/DB state đã lọc. NOT RUN dành cho ca chưa thực hiện. BLOCKED phải có lý do và điều kiện mở khóa. Phase 00 ghi riêng các probe chỉ đọc tại [PROGRESS.md](PROGRESS.md).

## Session 2 — runtime quality và article generation

| ID | Ca | Kết quả yêu cầu |
|---|---|---|
| S2-P01 | Gemini Standard/Advanced, HTTP 503/429, timeout, 401/403 | Chọn đúng model đã yêu cầu; trả mã và thông báo an toàn; không retry/fallback |
| S2-R01 | Source-verified knowledge chưa index / index cũ | Chỉ mục qua API có auth; UI hiển thị model, dimensions, indexedAt và stale revision; không trả vector |
| S2-R02 | Không có verified knowledge / không có index / similarity dưới ngưỡng | Lý do riêng; threshold giữ nguyên; không gọi generator khi không có context |
| S2-A01 | Bài dưới 70 từ; dùng thuật ngữ dinh dưỡng chung; sao chép nguyên văn hoặc thêm filler vào đoạn sao chép | Bài ngắn và sao chép có thông báo riêng; diagnostics gồm wordCount, longestCopiedSequence, ngramOverlapRatio, rejectionReason; bài hợp lệ qua; mọi từ chối trước FLUX và lưu content |
| S2-I01 | Bài dinh dưỡng có prompt ảnh grounded | Prompt tiếng Anh đi từ cùng Gemini result sang FLUX; không yêu cầu semantic image verification |
| S2-F01 | Dark Mode, lỗi API, double submit | Lỗi đọc được, tình trạng lỗi phân biệt; một submit đang chạy chỉ có một request |

Local regression baseline trước follow-up originality: backend Jest 10 suites PASS, 74 passed/28 skipped; backend build PASS; backend lint exit 0 với ba warning sẵn có ở fixture/test WF03. Frontend `node --test test/*.test.cjs` PASS (2 test files), production build PASS, ESLint PASS, `git diff --check` PASS. Live Gemini/FLUX, runtime DB indexing, human visual quality và acceptance UI thật: NOT RUN theo ràng buộc session.

### S2-A01 originality heuristic

- Normalize Unicode bằng lowercase tiếng Việt, canonical decomposition, bỏ dấu kết hợp, và quy `đ/Đ` về `d`; token hóa bằng Unicode letters/numbers. Validator so chuỗi từ liên tiếp, không so tập từ riêng lẻ.
- Từ chối nếu output dưới 70 từ; hoặc nếu có chuỗi liên tiếp trùng nguồn từ 18 từ; hoặc ít nhất 35% tập 5-gram nguồn trùng và có tối thiểu 12 5-gram trùng. Tỷ lệ là số 5-gram nguồn duy nhất trùng chia số 5-gram nguồn duy nhất, lấy mức cao nhất trong các summary.
- Diagnostics chỉ gồm số từ, độ dài chuỗi trùng dài nhất, tỷ lệ trùng n-gram và mã lý do. Log từ chối chỉ chứa các trường này cùng event name; không ghi nội dung, prompt, summary, response hay credential.
- Đây là heuristic đối chiếu văn bản, không phải phát hiện đạo văn ngữ nghĩa hay xác minh y khoa. Có thể bỏ sót diễn đạt lại sát nghĩa, và nguồn rất ngắn/thuật ngữ chuyên ngành có thể ảnh hưởng tỷ lệ n-gram. Ngưỡng cần được hiệu chỉnh bằng tập bài thực tế đã được phép dùng; không thay thế biên tập hoặc review y khoa.
- Follow-up regression run: backend `npm test -- --runInBand` PASS (10 suites passed, 1 skipped; 79 passed, 28 skipped); backend build PASS; lint exit 0 with three pre-existing WF03 fixture/test warnings; `git diff --check` PASS. Live AI and runtime services NOT RUN.

Runtime acceptance phải chạy riêng trong môi trường đã được operator cho phép: (1) đăng nhập UI, xác nhận một source đã review nhưng chưa index, bấm lập chỉ mục, kiểm model/dimensions/time và xác nhận API/UI không lộ vector; (2) gửi RAG khi không có index, rồi gửi khi index có nhưng similarity thấp, xác nhận hai thông báo riêng; (3) gửi Standard và Advanced tách biệt, kiểm response tier/model, xác nhận 503/429/timeout/auth hiện actionable và không có request lặp/fallback; (4) tạo bài dinh dưỡng, kiểm nội dung có mở/body/kết, nguồn grounding và ảnh liên quan món ăn; (5) xác nhận bài ở PENDING_REVIEW, không có medical verification hoặc publish; (6) thử một output ngắn/copy trong fixture harness (không ép provider trả output xấu) và xác nhận 422, không lưu content/image. Ghi request IDs và kết quả đã lọc, không lưu credential.

### Session 2 runtime acceptance results

- Gemini Standard `gemini-3.5-flash-lite`: live article generation PASS. Gemini Advanced `gemini-3.8-flash`: BLOCKED after a prior HTTP 503 and latest runtime timeout. Exact upstream root cause is unconfirmed; there is no automatic retry or fallback. No new article was created after the Advanced timeout.
- Gemini embeddings `gemini-embedding-2`: runtime MongoDB indexing PASS at 3072 dimensions. Runtime RAG threshold confirmed at `0.75`. Retrieval checks PASS: nutrition `0.8527546525`, traditional medicine `0.8730892554`, unrelated automotive query `NO_RELEVANT_RESULTS`. Only two indexed entries were in the corpus.
- Cloudflare FLUX.1 Schnell live image generation PASS. A Standard article and relevant food illustration were generated through the frontend. Earlier irrelevant-image and near-copy article issues improved through structured `imagePrompt` and originality validation.
- The successful article predates the final threshold adjustment. Retrieval was tested separately at 0.75; no end-to-end article generation at 0.75 is claimed. Session 2 MVP article path is accepted with these limitations; Advanced remains blocked.
- Originality validator: minimum 70 words; reject a consecutive copied sequence of at least 18 words; reject 5-gram overlap of at least 35% when at least 12 n-grams match. It is a heuristic and does not provide medical verification.
- Backend tests: 79 passed, 28 skipped; 10 suites passed, 1 skipped. Backend build PASS. Lint exit 0 with three pre-existing warnings. Frontend build, lint and two test files PASS as previously reported. Docker backend/frontend rebuilt and healthy. These results were reported/verified during acceptance and are not rerun in this documentation-only closeout.
- After backend recreation, the user verified all six persistence and review checks: article, image and body persisted; editorial status `PENDING_REVIEW`; medical status not verified. No real publishing occurred. WF04 was imported but not activated for testing.
- Next session: integrate short video generation and n8n workflows.

## Unit và integration

| ID | Loại / phase | Thao tác và điều kiện PASS |
| --- | --- | --- |
| U01 | Unit / 03 | Duyệt PENDING_REVIEW có AI NEEDS_REVIEW giữ nguyên AI decision, cập nhật editorial state/reviewer/time. Phê duyệt lặp trả 409. |
| U02 | Unit / 03 | Eligibility từ chối AI REJECTED, AI thiếu, cờ review chưa xong, dữ liệu legacy thiếu metadata, bài đã gửi và reconciliation PENDING/NEEDS_MANUAL_REVIEW. NEEDS_REVIEW chỉ hợp lệ với xác minh đúng quyền và đúng phiên bản. |
| U03 | Unit / 03 | UI hiển thị các lý do “Chờ xác minh y khoa”, “Cần đối soát” và “Đã tiếp nhận” đúng trạng thái API. Ẩn hành động khi bị chặn ở cả list và detail. |
| I01 | MongoDB / 03 | Gửi hai claim cùng content ID có điều kiện trên MongoDB thử. Một thành công, một 409. State cuối PUBLISHING/PENDING, review không đổi. Chỉ một lượt đến provider stub. |
| I02 | MongoDB / 03 | Callback hợp lệ chuyển PUBLISHED/CONFIRMED và lưu ID. Callback lặp hoặc sai trạng thái trả conflict hoặc cùng kết quả theo hợp đồng, giữ nguyên ID/thời điểm đã lưu. |
| I03 | MongoDB / 03 | Duyệt và từ chối đồng thời một fixture, chỉ một kết quả được công nhận và lưu. Nội dung đã sửa không dùng lại xác minh phiên bản cũ. |
| I04 | API / 04 | Tạo lịch với giờ hợp lệ, đọc lại sau reload. Tick lặp/cùng lúc chỉ có một job logic. Nếu chết giữa ghi job và callback, bản ghi giữ trạng thái đối soát, không tự gửi trùng. |
| I05 | API / 05 | CRUD hai loại mục, từ chối phân loại/URL không hợp lệ, 404 mục thiếu. WF01 chỉ lấy context đã kiểm chứng và lưu URL nguồn gốc. |
| I06 | Media / 06 | Một fixture render được MP4 H.264/AAC, SRT đồng bộ, file preview/phát mở lại được. Lỗi TTS/FFmpeg có trạng thái rõ, không sinh bản publishable. Thử phiên bản video chưa duyệt. |

## Workflow, bảo mật và regression

| ID | Phase | Thao tác và điều kiện PASS |
| --- | --- | --- |
| W01 | 05, 09 | Trigger WF01 qua Generator với chủ đề fixture. Kết nối Ollama, parse/validate, giữ AI medical record, lưu bản chờ duyệt. Thử timeout và phản hồi AI lỗi. |
| W02 | 03, 09 | WF02 xử lý fixture approve/reject riêng, ID sai và bài đã xử lý. Form được giới hạn truy cập theo cấu hình thử và không cấp quyền xác minh y khoa ngầm. |
| W03 | 03, 09 | WF03 từ UI báo tiếp nhận. SIMULATION ghi log mô phỏng, giữ Facebook ID/ngày đăng rỗng, không gọi Buffer. Với REAL→stub chạy claim, mapping ID/link và callback. |
| W04 | 03, 09 | Stub trả queued, timeout, thiếu link, permalink ngoài mẫu và callback DB lỗi. Không kết luận đăng thành công khi thiếu bằng chứng. Đọc lại trạng thái sau callback lỗi, đưa vào đối soát nếu chưa xác nhận và không gửi lại. |
| W05 | 04, 09 | Schedule Trigger chạy hai mốc ở timezone demo. Tick lặp không sinh bài/job trùng. Lịch đăng bỏ qua bài chưa xác minh và không chọn bài đang đối soát; bài fixture đủ gate chỉ ghi SIMULATION, không gọi provider và không chuyển content sang published. |
| W06 | 09 | So sánh phiên bản export và runtime đã lọc. Đếm node nối từ trigger trên từng graph, loại disabled/orphan. Kiểm chứng ba workflow có ≥12 node có chức năng mỗi workflow. |
| S01 | 03, 09 | Không có session, Origin sai, key nội bộ sai hoặc quyền reviewer thiếu đều bị từ chối bằng mã phù hợp. Thao tác sai auth chạy trên fixture hoặc stub cô lập. Key không hiện ở client, response hoặc log. |
| S02 | 07, 08, 09 | Từ bên ngoài, GET nội dung quản trị yêu cầu auth và endpoint log/callback/editor/DB được giới hạn. Giới hạn route preview/media và kiểm tra HTTPS, quyền truy cập n8n form, Origin sau proxy. |
| R01 | 03, 07, 09 | Bản ghi cũ APPROVED/HUMAN_APPROVED vẫn đọc được. Bản PUBLISHED giữ URL và ngày. Mọi bản thiếu xác minh cho phiên bản hiện tại đều bị chặn, kể cả AI APPROVED. |
| R02 | 05, 06, 09 | Nguồn mẫu có provenance, tài nguyên media có quyền sử dụng, không có dữ liệu bệnh nhân. Thay phiên bản script/video yêu cầu duyệt lại đúng phần. |

## E2E, triển khai và demo

| ID | Điều kiện PASS |
| --- | --- |
| E01 | Đăng nhập → Generator → bài fixture → duyệt biên tập → xác minh theo quyền khi cần → WF03 SIMULATION → log/trạng thái UI. Quay lại màn hình vẫn thấy dữ liệu thật. |
| E02 | Chạy lịch tạo và lịch xuất bản môi trường thử, Calendar khớp thời điểm và trạng thái, tick trùng không làm phát sinh tác vụ trùng. |
| E03 | Tạo mục kiến thức có nguồn → tạo bài/script → render video → preview → duyệt → kiểm soát eligibility video, chạy adapter ở stub nếu có. |
| E04 | Test live được phép riêng. Đối chiếu Buffer ID, Facebook URL/ID, thời điểm và DB. Với video, file HTTPS còn truy cập được khi Buffer đọc, đúng định dạng và xác minh có media trên Fanpage. Chấm text và video riêng. |
| D01 | Trên VPS được phép, chạy health HTTPS, truy vấn DB qua Frontend, xác nhận cổng nội bộ và thử Ollama/render theo tài nguyên. Nếu chưa có VPS, chỉ nghiệm thu tính đầy đủ của cấu hình/runbook. |
| D02 | Restore backup MongoDB, n8n và media vào môi trường mới tách biệt và kiểm tra quyền/key qua credential thử. Ghi thời điểm, phiên bản và kết quả tái tạo. |

Checklist demo Phase 09 theo E01 → E02 → E03, sau đó đối chiếu trạng thái E04/D01/D02. Đính kèm kết quả thực tế theo Requirement ID. E2E scaffold sử dụng AppModule và cấu hình MongoDB của môi trường, cần cách ly trước khi chạy. [Jest](backend/jest.config.ts) · [E2E bootstrap](backend/test/app.e2e-spec.ts#L10)

## Regression Phase 03

Từ thư mục `backend`, chạy `PHASE03_TEST_MONGOD=/đường-dẫn-tuyệt-đối/mongod npm test -- --runInBand`. Bộ fixture khởi động một MongoDB riêng dưới `/tmp`, tạo Unix socket riêng và khởi tạo module NestJS với cấu hình test. Khi thiếu biến này, Jest skip suite tích hợp. Không dùng URI của dự án. Bộ fixture WF03 diễn giải node Code, Set, IF, HTTP và cạnh đã checkout. Nó chuyển HTTP Backend qua Supertest và Buffer sang stub. Việc kiểm chứng cách n8n runtime thực thi credential, routing và expression vẫn là mốc riêng.

Từ thư mục `frontend`, chạy `node --test test/phase03-publishing-status.test.cjs`. Test render thông báo API, trạng thái khi thiếu hợp đồng Backend và việc dùng component chung trong danh sách/chi tiết. Kiểm tra build từng ứng dụng bằng `npm run build`. Frontend có thể build trong bản sao tạm và không sao chép env runtime.

| ID | Hành vi và bằng chứng |
| --- | --- |
| T03-01 | Approve giữ nguyên AI; approve/reject đồng thời chỉ một transition thành công. |
| T03-02 | AI NEEDS_REVIEW hoặc APPROVED cùng duyệt biên tập vẫn bị chặn khi thiếu xác minh. |
| T03-03 | API từ chối thiếu key, dùng internal key cho vai reviewer, body tự chỉ định danh tính và cấu hình reviewer thiếu. |
| T03-04 | Xác minh lưu identity từ cấu hình, decision, giờ, ghi chú, nguồn, fingerprint và lịch sử. |
| T03-05 | Xác minh đạt đúng phiên bản mở gate khi đủ điều kiện, AI REJECTED vẫn chặn. |
| T03-06 | Quyết định xác minh mới nhất bị từ chối chặn claim. |
| T03-07 | Đổi nguồn làm fingerprint cũ mất hiệu lực, không thể gửi lại revision cũ. |
| T03-08 | Callback thiếu/sai attempt bị chặn với claim mới. Bài đã đăng không claim lại. |
| T03-09 | Hai lượt WF03 cùng bài, MongoDB fixture chỉ cấp một claim và provider stub chỉ nhận một lần. |
| T03-10 | PUBLISHING/PENDING và APPROVED bị lệch trạng thái đối soát đều chặn claim. |
| T03-11 | SIMULATION mặc định bỏ qua claim, chỉ ghi log SIMULATED và giữ nguyên trạng thái đăng thật. |
| T03-12 | Callback lỗi trước/sau ghi, đọc lại lỗi và provider pending/timeout không sinh lần gửi thứ hai. |
| T03-13 | UI render nguyên lý do từ Backend và hiện trạng thái rõ khi không nhận được hợp đồng. |
| T03-14 | Bản ghi legacy đọc được và không được tự cấp xác minh. |
| T03-15 | Backend và Frontend build thành công. |

Ghi kết quả chạy trong [PROGRESS.md](PROGRESS.md) và [báo cáo Phase 03](docs/PHASE_03_REPORT.md).

## T031-01 — Candidate WF03 với provider stub

Chạy từ root repository. Helper `--self-test` chỉ ghép JSON fixture, kiểm tra guard và xuất candidate thử trong thư mục tạm riêng. Dùng binary `mongod` có sẵn. Jest khởi tạo MongoDB fixture qua Unix socket và chuyển mọi HTTP node sang Backend fixture hoặc provider stub.

```bash
set -euo pipefail
result="$(./scripts/phase03_1_workflow_sync.py --self-test)"
printf '%s\n' "$result"
fixture="$(printf '%s\n' "$result" | sed -n 's/^FIXTURE_CANDIDATE=//p')"
test -f "$fixture"
cd backend
PHASE03_TEST_MONGOD=/đường-dẫn-tuyệt-đối/mongod \
  PHASE031_TEST_WF03_FIXTURE="$fixture" npm test -- --runInBand --runTestsByPath test/phase03-publishing.spec.ts
```

- **PASS** khi request có payload `publishingMode=LIVE` vẫn tạo đúng một log `SIMULATED / SIMULATION`, fixture cố tình ép LIVE dừng tại mode gate và provider stub nhận 0 request. Không đi tới claim, update published hay đánh dấu đối soát. So sánh bản ghi trước/sau phải bằng nhau.
- **PASS kiểm tra preflight** khi thử PTY không echo key, API fixture chỉ nhận GET, schema Swagger của instance hỗ trợ GET version và `publishIfActive=false`, và candidate fixture dùng quyền thư mục/tệp `0700/0600`. Các kiểm tra này không xác nhận quyền ghi hoặc trạng thái graph runtime.
- **Nghiệm thu n8n cô lập khi có môi trường thử riêng**. Dùng cùng version n8n, DB và Backend fixture riêng, cấu hình test, endpoint provider stub nội bộ và chặn egress tới Buffer/Facebook. Dùng bản sao candidate với webhook path fixture và hai credential HTTP test, giữ LIVE bị ngắt. Trước/sau trigger, đối chiếu content, log và các counter của Backend/provider. Thử payload yêu cầu LIVE, mode SIMULATION và sai fingerprint. PASS khi chỉ ca hợp lệ ghi log, sai fingerprint bị chặn và cả ba ca có 0 provider, claim hay callback publish. Chỉ dùng test harness hoặc instance cô lập cho ca ép mode LIVE.

Kết quả phiên này gồm 19/19 Jest PASS với binary MongoDB 7.0.28 fixture. Nghiệm thu trên engine n8n cô lập vẫn NOT VERIFIED. [Quy trình đồng bộ](docs/PHASE_03_1_WORKFLOW_SYNC.md)

## T031-02 — Guarded draft update với mock n8n API

Chạy từ root repository bằng `python3 -B scripts/test_phase03_1_workflow_sync.py -v`. Mock thay HTTPConnection và ghi lại method/path. Kiểm tra chỉ một PUT đến đúng WF03 draft, có `publishIfActive=false`, snapshot (file `0600`, thư mục `0700`) tồn tại trước PUT và GET cuối trả revision mới đúng payload, còn unpublished.

Các ca chặn gồm từ chối xác nhận, đổi hash trong lúc chờ, file không an toàn, mapping credential hoặc cạnh LIVE bị sửa, revision/activation đổi trước PUT, dữ liệu snapshot chứa key và đích PUT khác WF03. Với PUT mất phản hồi hoặc GET cuối lệch, PASS khi đọc lại một lần, giữ snapshot và không retry.

**Kết quả** 14/14 mock test PASS. T031-01 cũng đã chạy lại trực tiếp trên candidate có SHA-256 `d806aea5b3a4943e2a0356025339445fdb38e31aaed531e4b9c20f8db9badf56`, suite 19/19 Jest PASS với MongoDB riêng và provider stub. Không gửi PUT n8n thật. [Runbook guarded update](docs/PHASE_03_1_WORKFLOW_SYNC.md#candidate-và-guarded-draft-update)

## T031-03 — Candidate đã sửa và validation đầy đủ

- **Schema PASS** với request schema Swagger 1.1.1 đang phục vụ. Validator kiểm tra trường bắt buộc, kiểu, enum, độ dài, format, object/list lồng nhau, `anyOf`, nullable và trường chỉ đọc. Swagger để mở nội dung bên trong một số trường như node `parameters` và `connections`. Hai phần này còn được đối chiếu nguyên vẹn với candidate đã rà và kiểm tra graph riêng.
- **Diff PASS** khi candidate mới bằng chính xác candidate đã rà sau khi bỏ `description: null`. SHA-256 mới là `377d61b8a875b0f09ba85c5ec882121c6b730880274b3b84fc53e2ffdd721d79`. Không viết lại file sự cố.
- **Mock PASS 30/30**. Chạy `python3 -B scripts/test_phase03_1_workflow_sync.py -v` và `python3 -B scripts/test_phase03_1_workflow_diagnose.py -v` từ root. Bao gồm 27 ca trước và 3 ca mới về constraint lồng nhau, nullable/union/read-only và HTTP 400 với field path đã lọc. Mock xác nhận helper chỉ PUT một lần và GET đối chiếu ngay sau lỗi.
- **Tích hợp PASS 19/19**. Chạy T031-01 với `PHASE031_TEST_WF03_FIXTURE=/tmp/sma-wf03-preflight-xz08kjn0/wf03.draft.put.json` và MongoDB fixture. Payload yêu cầu LIVE vẫn chỉ ghi log. Khi test ép mode LIVE, candidate dừng tại mode gate. Không claim, callback cập nhật published hoặc gọi provider.
- **Runtime draft update — USER-CONFIRMED PASS, không lặp thao tác**. Người vận hành báo PUT đúng workflow ID trả HTTP 200; revision mới `7b905ba6-e39a-4c8b-a113-0250e17a4f68`; GET hậu kiểm khớp candidate; WF03 vẫn unpublished.
- **Post-update candidate E2E — PASS trên n8n fixture**. Chạy `python3 -B scripts/test_wf03_n8n_engine.py /tmp/sma-n8n-engine.Xy1QMu/node_modules/.bin/n8n /tmp/sma-wf03-preflight-xz08kjn0/wf03.draft.put.json 377d61b8a875b0f09ba85c5ec882121c6b730880274b3b84fc53e2ffdd721d79`: một log SIMULATED, 0 claim/publish/provider request; SQLite fixture restore cũng mở credential fixture và mô phỏng được. Không chạy trên runtime n8n.
- Rollback snapshot do người vận hành cung cấp: `/tmp/sma-wf03-rollback-mg0siohn/wf03.before.json`, SHA-256 `43970706c5e2b2ee5baf9766c8b6dbad20f8b5a9ef6a981f3251cd0ad19c5dc8`; checksum và mode `0600` được xác minh read-only. Giữ snapshot, không rollback.

Kết quả có phạm vi validation cục bộ, mock HTTP và graph fixture. PUT runtime và test trên engine n8n chưa chạy. [Runbook candidate mới](docs/PHASE_03_1_WORKFLOW_SYNC.md#cổng-hiện-tại--candidate-đã-sửa)
# Kiểm thử lịch Phase 04

| ID | Tiêu chí PASS | Bằng chứng |
|---|---|---|
| T04-01 | Yêu cầu không xác thực bị từ chối, cùng chủ đề và phút UTC chỉ tạo một job, chỉ hủy job đang chờ | Jest/MongoDB cô lập PASS |
| T04-02 | Hai tick chỉ ghi một log mô phỏng, bài thiếu xác minh bị chặn và bài đủ điều kiện giữ nguyên trạng thái | Jest/MongoDB cô lập PASS |
| T04-03 | Webhook WF01 nhận topic một lần, job báo đã chuyển yêu cầu | Jest với webhook stub PASS |

Kiểm thử tick n8n và giao nhận webhook ở runtime phụ thuộc nhập WF04 với credential hệ đích. Trạng thái NOT RUN.

## Kiểm thử tri thức Phase 05

T05-01 Jest/MongoDB cô lập PASS. API yêu cầu key, chỉ lưu URL HTTPS, chỉ cấp context đã đối chiếu. URL lưu cùng bài đến từ DB, và sửa mục làm mất quyền dùng revision cũ. Ca tạo qua n8n Phase 05 và Ollama/stub đang NOT RUN.

## Video và engine Phase 03.1/06

| ID | Bằng chứng |
|---|---|
| T031-04 | PASS trên n8n 2.46.7/SQLite tạm bằng `scripts/test_wf03_n8n_engine.py`. Request webhook có mode LIVE vẫn tạo một log SIMULATED và 0 claim, callback xuất bản hoặc provider request. |
| T06-01 | PASS với eSpeak tiếng Việt và FFmpeg thật. Có MP4/H.264/AAC, SRT có timecode, API file trả HTTP 206 với key, reviewer thật dùng credential fixture và hai yêu cầu mô phỏng chỉ ghi một log. |
| T06-02 | PASS với Ollama stub và binary TTS thử bị thiếu. Kịch bản mang nhãn OLLAMA, video FAILED có giai đoạn lỗi. |
| T06-03 | Buffer GraphQL/Tus provider stub trên loopback: video đã review đúng revision và content đủ eligibility có một claim thắng khi gửi đồng thời; phản hồi `sent` có Buffer/Facebook IDs cập nhật content, video và log. HTTP 503 không retry; article giữ `PUBLISHING/NEEDS_MANUAL_REVIEW`, video chuyển `NEEDS_MANUAL_REVIEW`, lần gọi sau bị chặn. Không gọi Buffer/Facebook thật. |

Nguồn xác minh capability provider: Buffer API hiện yêu cầu upload asset lên `uploads.buffer.com` trước, chấp nhận file upload một request tối đa 100 MiB, cần scope `assets:write`, và video được gắn qua `video.id` vào `createPost`; xem [Hosting Media](https://developers.buffer.com/guides/hosting-media.html) và [Create Video Post](https://developers.buffer.com/examples/create-video-post.html). Adapter hiện hỗ trợ file tối đa 100 MiB; upload lớn hơn, scopes và channel eligibility cần kiểm tra riêng. E2E live NOT RUN.

Suite Backend dùng `PHASE06_TEST_TTS` và `PHASE06_TEST_FFMPEG` trỏ binary tuyệt đối trong môi trường thử. Nếu thiếu một binary, Jest skip T06-01. Không dùng dữ liệu bệnh nhân hoặc provider thật.

## Tình trạng E2E n8n Phase 09

| ID | Kết quả | Bằng chứng |
|---|---|---|
| W01 | PASS trong fixture tích hợp | `scripts/test_wf01_knowledge_n8n.py` chạy riêng WF01 Phase 05 qua n8n, Ollama stub, API Backend và MongoDB tạm. Provenance URL + knowledge revision từ mục fixture đã đối chiếu được lưu; AI `NEEDS_REVIEW`; topic lấy từ yêu cầu, không nhận topic do model trả. Không load WF02. |
| W02 | BLOCKED | Targeted fixture `scripts/test_mvp_n8n.py --wf02-only`: unauthenticated start GET HTTP 401; authenticated start GET HTTP 200; chọn content POST HTTP 200. GET `/form-waiting/<redacted>` timeout sau 15 giây, không có HTTP status; quyết định approve/reject chưa được gửi. Token không ghi log. Báo cáo trước trỏ line 249; harness hiện tại có request tương ứng quanh line 287–290. |
| W03 | PASS riêng trên n8n fixture Phase 03.1 | Yêu cầu LIVE chỉ ghi log SIMULATED; 0 claim/publish/provider request. |
| W04 | PASS trong fixture tích hợp | `scripts/test_wf04_schedule_e2e.py` chạy WF04 trigger mỗi 2 giây trên n8n tạm → Backend/MongoDB fixture → WF01/Ollama stub. Lịch tạo dispatch một lần và tạo đúng một draft `PENDING_REVIEW`. Lịch PUBLISH thiếu xác minh y khoa bị `BLOCKED`; lịch PUBLISH đủ gate dùng test-only reviewer identity và chỉ ghi một log `SIMULATED`, content vẫn APPROVED, ID/ngày đăng rỗng, provider không cấu hình. Danh tính synthetic chỉ kiểm tra authorization flow, không biểu thị reviewer thật hoặc chuyên môn. |
| W05 | PASS trong fixture; live NOT RUN | Schedule E2E chứng minh job đủ gate ghi đúng một log SIMULATION sau nhiều tick, giữ nguyên content APPROVED, không có Facebook/Buffer IDs hoặc publishedAt. Tick lặp không tạo draft trùng. |
| W06 | PASS source graph check | Đã có graph/revision/runtime checks trong helper WF03. Đối chiếu WF01/02 runtime sau cập nhật còn chờ. |

Không chạy lại toàn bộ suite WF02 để điều tra tại checkpoint này. Tiếp tục ở final integration với đoạn riêng có HTTP trace đã lọc và state execution SQLite fixture read-only.

Backend regression Phase 09 chạy với đủ fixture: 4 suite, 31/31 PASS, bao gồm T06-03 Buffer video stub và SIMULATION không gọi provider/không đánh dấu published. Lệnh đặt `PHASE03_TEST_MONGOD`, `PHASE06_TEST_TTS`, `PHASE06_TEST_FFMPEG`, `PHASE08_TEST_DBTOOLS` và `PHASE031_TEST_WF03_FIXTURE`; xem [acceptance report](docs/PHASE_09_ACCEPTANCE.md) để biết artifact paths và phạm vi cô lập.

## Smoke Frontend Phase 07

PASS `python3 scripts/test_mvp_frontend.py PATH_NEXT_BUILD` qua Next production build với stub loopback. GET dữ liệu và media cần xác thực, tick nội bộ bị chặn từ browser, sai Origin trả 403, dashboard/Posts/Logs/Workflows render dữ liệu đã kiểm chứng từ response của stub. Jest xác nhận API lịch sử cần quyền và lọc đúng mode mô phỏng.

Kết quả acceptance bổ sung: Frontend ESLint và `npx tsc --noEmit` PASS. Next.js 16.5.0 production build trong thư mục tạm PASS. `python3 scripts/test_mvp_frontend.py <build-tạm> /tmp/sma-n8n-engine.Xy1QMu/node_modules/playwright /usr/bin/google-chrome` PASS: auth/CSRF/data smoke, Calendar submit+reload và Knowledge filters cho `kind`/`tradition`. Chỉ dùng HTTP loopback stub, không gọi Backend production.

## Chuẩn bị triển khai Phase 08

- T08-01 PASS. Health process và readiness MongoDB trả 200 trên fixture, kết nối chưa mở trả 503.
- T08-02 PASS. `PHASE08_TEST_DBTOOLS` trỏ tới MongoDB Database Tools 100.20.1. Dump và restore dùng socket MongoDB tạm, khác tên database. Bài nguồn và lịch sử reviewer khớp sau phục hồi, namespace ban đầu giữ dữ liệu.
- Compose base và overlay VPS `config --no-interpolate --quiet` PASS. Caddy `validate` PASS với domain fixture và không chạy server. Build/lint/smoke Next bản đã vá PASS. Docker daemon, HTTPS VPS và restore backup runtime NOT RUN.
# Muse PoC — kiểm thử cục bộ Phase A

| ID | Ca | Kết quả yêu cầu |
|---|---|---|
| M01 | Thiếu/sai Muse Bearer | 401; không claim/ghi dữ liệu |
| M02 | `MUSE_POC_ENABLED=false` | Fail closed |
| M03 | Queue rỗng | `job:null`, không lỗi |
| M04 | Tạo job thiếu internal key | 401 |
| M05 | Hai claim đồng thời | Tối đa một job cho một claim |
| M06 | Sai claim hoặc gửi lặp | 400/409; không tạo result trùng |
| M07 | ARTICLE JSON | COMPLETED và đọc lại được |
| M08 | PNG hợp lệ | Kiểm signature, lưu filename ngẫu nhiên, internal download |
| M09 | MP4 hợp lệ | Kiểm `ftyp`, lưu media metadata |
| M10 | Signature không khớp | 400, job vẫn PROCESSING |
| M11 | Ảnh quá 12 MiB | 400 |
| M12 | Failure callback | Chỉ claimant hiện tại được ghi FAILED; thông tin token redacted |
| M13 | Gateway path/method ngoài allowlist | 404, upstream không nhận |
| M14 | Gateway route hợp lệ | Forward Bearer + body tới upstream stub |

Lệnh kiểm chứng PoC:

```bash
cd backend
PHASE03_TEST_MONGOD=/tmp/social-media-phase03-mongo.Bp50M4/mongod npm test -- --runInBand --config ./test/jest-e2e.json test/muse-poc.e2e-spec.ts
PHASE03_TEST_MONGOD=/tmp/social-media-phase03-mongo.Bp50M4/mongod npm test -- --runInBand
cd ..
node --test scripts/muse-poc-gateway.test.mjs
```

Kết quả lần chạy Phase A: PoC E2E 7/7 PASS; toàn bộ backend 4 suites passed, 27 passed/4 skipped; gateway 1/1 PASS. Runtime Muse và workflow n8n chưa chạy. Bằng chứng chi tiết tại [MUSE_POC_TEST_REPORT.md](MUSE_POC_TEST_REPORT.md).

## Muse Phase B — isolated external acceptance (chưa chạy)

| ID | Ca | Tiêu chí PASS | Hiện trạng |
|---|---|---|---|
| B1 | ARTICLE tiếng Việt | 300–500 từ, title/body/hashtags JSON, job COMPLETED, result GET khớp; không tạo Content/publish | NOT RUN; Muse auth chưa xác minh |
| B2 | ARTICLE_WITH_IMAGE | AI image thật, upload multipart ≤12 MiB, lưu persistent, FFmpeg decode exit 0 và mở ảnh được | NOT RUN |
| B3 | VIDEO | ~30s, 9:16 1080x1920, narration/subtitle burned-in, ≤4 visual; ffprobe và full decode pass | NOT RUN; source hiện chỉ check `ftyp` |
| B4 | Muse schedule | Tối đa một job/run, thử sau manual B1–B3, ghi quota UI trước/sau; không tạo schedule trong prep | NOT RUN / chưa được phép tạo |
| B5 | WF05 n8n test | Một workflow execution tạo 1 job, status GET lấy COMPLETED và result; n8n test credentials/SQLite riêng | NOT RUN; export chưa import |

Chạy trong Compose project riêng `sma-muse-poc-test`; MongoDB và media volumes độc lập. Không dùng production `.env`, backend host port, Mongo host port, Facebook/Buffer hoặc WF01–WF04. Quick Tunnel chỉ trỏ `127.0.0.1:13002` (gateway route allowlist). Operator approval và Docker inventory là cổng trước khi khởi chạy. Runbook: [MUSE_PHASE_B_PREPARATION.md](docs/MUSE_PHASE_B_PREPARATION.md).

### Network correction regression

| ID | Ca | Kết quả |
|---|---|---|
| T-BNET-01 | Compose resolves; Mongo/Backend only on internal network; Gateway/n8n on both networks; access is bridge; no DB/Backend host ports; Gateway/n8n loopback ports configurable; volumes test-prefixed | `node --test scripts/test_muse_poc_compose.test.mjs` — PASS |
| T-BNET-02 | Gateway rejects non-allowlisted, publish and Facebook paths while forwarding only allowed POST; Muse API rejects missing/invalid Bearer | gateway Node test PASS; Muse API isolated Mongo E2E 7/7 PASS |
| T-BNET-03 | Runtime Gateway binding `127.0.0.1:13002`, process healthy and request response | NOT RUN after Compose fix; static tests are not runtime evidence |
