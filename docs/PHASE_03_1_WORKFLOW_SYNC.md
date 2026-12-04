# PHASE 03.1 — CORRECTED CANDIDATE READY FOR UPDATE

## Cổng hiện tại — Candidate đã sửa

Người vận hành xác nhận authenticated reconciliation trả **`NOT_APPLIED`**. WF03 `sb3fWNQ16evIvHbv` vẫn ở revision `3e5fab6f-85f1-419b-abf9-2750e2cb3103`, `active=false`, `activeVersionId=null`, `archived=false`. Cấu hình khớp snapshot rollback. Graph runtime cũ vẫn có đường LIVE, nên giữ WF03 unpublished. WF01/WF02 active với revision và chỉ số đối chiếu khớp mốc trước. Đã đóng lần cập nhật thất bại mà không rollback.

Candidate đã sửa là `/tmp/sma-wf03-preflight-xz08kjn0/wf03.draft.put.json`, SHA-256 `377d61b8a875b0f09ba85c5ec882121c6b730880274b3b84fc53e2ffdd721d79`, file `0600`, thư mục `0700`. Thay đổi duy nhất là bỏ thuộc tính `description: null`. Đã kiểm tra toàn bộ constraint được khai báo trong Swagger 1.1.1 với `jsonschema` 4.10.3 sẵn có trên host. Node ID, webhook, credential reference, URL, settings, node parameters và connections giống chính xác candidate đã rà. Một trigger bật tới được 16 node. Ba HTTP node tới được chỉ đọc nội dung hoặc ghi simulation log. Cạnh LIVE vẫn ngắt ngay cả khi ép mode.

Chỉ sau phê duyệt ghi draft riêng, lệnh cập nhật dự kiến là:

```bash
cd ~/social-media-automation && ./scripts/phase03_1_workflow_sync.py --update-draft /tmp/sma-wf03-preflight-xz08kjn0/wf03.draft.put.json --sha256 377d61b8a875b0f09ba85c5ec882121c6b730880274b3b84fc53e2ffdd721d79
```

Helper đọc key ẩn qua `/dev/tty`, kiểm tra Swagger và dựng lại payload từ draft hiện tại. Người vận hành phải gõ chính xác `UPDATE sb3fWNQ16evIvHbv`. Helper lưu snapshot rollback mới, kiểm tra lại hash, revision và inactive state ngay trước PUT duy nhất với `publishIfActive=false`, rồi GET hậu kiểm. Nếu API từ chối, helper báo mã HTTP và chỉ in field path hoặc quy tắc validation đã lọc. Nó giữ snapshot và không retry. Giữ cửa sổ không có người sửa draft đồng thời. Publish và activate cần bước duyệt riêng.

Mock/fixture **30/30 PASS** và candidate mới **19/19 Jest PASS** với MongoDB fixture và provider stub. Chưa gửi PUT, rollback, publish, activate hoặc gọi provider. [Chi tiết nghiệm thu](../TEST_PLAN.md#t031-03--candidate-đã-sửa-và-validation-đầy-đủ)

## Lịch sử đối soát chỉ đọc

Lần guarded PUT trước đã được thử một lần. Hậu kiểm ban đầu chưa xác nhận candidate. Kết quả `UNKNOWN` khi thiếu GET xác thực đã được thay bằng `NOT_APPLIED` sau lần đối soát của người vận hành.

```bash
cd ~/social-media-automation && python3 -B scripts/phase03_1_workflow_diagnose.py
```

[Helper chẩn đoán](../scripts/phase03_1_workflow_diagnose.py) xác minh hai file đã ghi nhận, đọc key ẩn từ `/dev/tty` và chỉ GET n8n trên loopback. Nó in revision, activation, đường đi từ mọi trigger được nhận diện, các trường khác nhau theo tên đã rà và một dòng `RESULT=`. Giá trị node parameter, ID credential và payload không xuất ra terminal. Helper đối chiếu lại draft revision, active flag và graph published của WF01/WF02. Bằng chứng cũ không ghi active revision ID riêng, nên chỉ đối chiếu được draft revision và active flag với mốc cũ, đồng thời báo published revision và các chỉ số so sánh hiện tại.

## Artefact và nguyên nhân đã xác định

| File | SHA-256 xác minh | Quyền |
| --- | --- | --- |
| `/tmp/sma-wf03-preflight-jdbdrkdr/wf03.draft.put.json` | `d806aea5b3a4943e2a0356025339445fdb38e31aaed531e4b9c20f8db9badf56` | File 0600, thư mục 0700 |
| `/tmp/sma-wf03-rollback-8s6q4c00/wf03.before.json` | `43970706c5e2b2ee5baf9766c8b6dbad20f8b5a9ef6a981f3251cd0ad19c5dc8` | File 0600, thư mục 0700 |

Candidate gốc chứa `description: null`. Swagger 1.1.1 của instance định nghĩa `description` là chuỗi tùy chọn và không nullable. Validator cũ chỉ kiểm tra tên trường và bỏ sót kiểu giá trị. Đây là lỗi preflight có thể dẫn đến PUT bị từ chối. Chưa có mã HTTP thực tế của lần PUT. Đã sửa validator cục bộ và bỏ description null tùy chọn khi chuẩn bị payload mới. Hai artefact gốc được giữ nguyên.

Hậu kiểm cũ yêu cầu revision mới, so nguyên văn tất cả trường writable, kiểm tra chia sẻ/tag/folder rồi kiểm tra graph SIMULATION. Nó gom lỗi phản hồi PUT và lỗi GET vào một thông báo. GET hợp lệ vẫn có thể khác JSON request ở trường trống, timestamp node do server tạo hoặc mặc định được bổ sung. Comparator mới chỉ chuẩn hóa trường trống tương đương, timestamp sinh tự động, cờ node false mặc định và các dạng mặc định đã xác định. Nó giữ so sánh nghiêm ngặt đối với `binaryMode`, các giá trị engine thực, quyền gọi rộng hơn, node parameters, credential reference, webhook identity và thứ tự/cạnh của graph. Nó đối chiếu cả folder ID trong `parentFolder`, dạng mà GET trước PUT đã trả. Thiếu bằng chứng chia sẻ/folder vẫn là thiếu bằng chứng.

## Diễn giải kết quả

| RESULT | Điều kiện |
| --- | --- |
| `APPLIED_VERIFIED` | Có revision mới, vẫn unpublished, candidate khớp về cấu hình, metadata cần giữ và kiểm tra SIMULATION-only PASS. |
| `NOT_APPLIED` | Graph, cấu hình và metadata hiện tại khớp bản gốc; không suy diễn nguyên nhân hoặc diễn biến giữa hai lần đọc. Nếu graph cũ vẫn có đường LIVE, giữ WF03 unpublished. |
| `PARTIAL_OR_UNEXPECTED` | Trạng thái kích hoạt hoặc cấu hình quan trọng khác dự kiến, có đường LIVE, hoặc revision không phù hợp với cấu hình candidate. |
| `UNKNOWN` | Thiếu GET xác thực hoặc dữ liệu trả về thiếu bằng chứng thiết yếu. |

Guarded PUT trước đó đã được thử một lần và được đóng với `NOT_APPLIED`. Giữ nguyên candidate lịch sử và snapshot rollback. Candidate mới đã được kiểm tra tĩnh và trên fixture. Nghiệm thu engine n8n vẫn chưa chạy.

## Bằng chứng runtime

| Hạng mục | Kết quả | Phạm vi bằng chứng |
| --- | --- | --- |
| Frontend, Backend, MongoDB | PASS | GET login, health qua Next và contents đều HTTP 200. Đã đọc 16/16 bản ghi có cả `publishingEligibility` và `contentRevision`. |
| n8n readiness | PASS | GET `/healthz/readiness` HTTP 200. |
| Rebuild, Docker health và hiển thị Posts | NOT VERIFIED độc lập | Người dùng xác nhận build Backend/Frontend, Backend healthy, Frontend ở localhost:13000 và Posts hiển thị đủ 16 bản ghi, tách AI, biên tập và y khoa. Docker socket từ chối truy cập. |
| Trạng thái WF03 và execution | NOT VERIFIED độc lập | Người dùng xác nhận WF03 Dynamic đã unpublished và có 0 execution chờ trước deployment. Kết quả này phản ánh thời điểm người dùng kiểm tra. |
| Đọc workflow runtime | PASS theo bằng chứng người vận hành | Authenticated preflight chạy thành công. Swagger 1.1.1, GET draft/version, schema PUT và cờ `publishIfActive=false` đều PASS. WF01 khớp, WF02 khác trigger, WF03 khác connections, credential reference và URL so với export. |
| Rollback resources | PASS cho sự hiện diện của file/thư mục backup | Người dùng xác nhận hai tag `social-media-automation-laptop-backend:pre-phase03` và `social-media-automation-laptop-frontend:pre-phase03`, SQLite integrity OK và backup có 5 workflows, 5 credentials. Đã xác nhận đường dẫn backup MongoDB `/home/hanguyen/social-media-pre-phase03-20261203-234801.archive.gz` và backup n8n `/home/hanguyen/n8n-pre-phase03-20261203-234841` tồn tại. Khả năng dùng tag và restore vẫn NOT VERIFIED độc lập. |
| SIMULATION candidate thực tế qua fixture | PASS | Candidate của người vận hành có hash và mode file đúng. Jest 19/19 PASS với MongoDB riêng và provider stub, gồm T031-01 dùng đúng file candidate này. Payload yêu cầu LIVE vẫn chỉ ghi log. Khi fixture ép mode LIVE, graph dừng ở mode gate. |
| Guarded draft update | PASS trên mock API | 14/14 test PASS. PUT vào n8n thật chưa chạy. |
| SIMULATION n8n runtime | NOT VERIFIED | Chưa chạy workflow. Cần cùng graph trên instance n8n cô lập. |
| Sửa nhãn Frontend | PASS ở source/build | Bỏ địa chỉ Backend hard-code trong UI, ghi rõ ba mục workflow tham chiếu và chưa có trạng thái runtime, tách wording AI khỏi quyết định y khoa và duyệt biên tập. Node render test và Next build trong thư mục tạm PASS. Chưa triển khai bản chỉnh nhãn. |
| Xác minh y khoa thật / đăng thật | BLOCKED / NOT VERIFIED | Cần người được chỉ định và quyền riêng. Không dùng các bài hiện có làm fixture. |

Nếu cần kiểm tra Docker từ terminal của người vận hành, lệnh tối thiểu là `sudo docker compose --env-file infrastructure/.env -f infrastructure/compose.yaml ps --all`. Để đối chiếu khả năng rollback, dùng `sudo docker image inspect --format '{{.Id}}' social-media-automation-laptop-backend:pre-phase03 social-media-automation-laptop-frontend:pre-phase03`. Chỉ cần chia sẻ output đã giới hạn field.

## Bản ghi cần đối soát

Nguồn là GET `/api/backend/contents`. Chỉ ghi hậu tố ID và dấu hiệu có dữ liệu publish. API PublishingLogs hiện chỉ hỗ trợ ghi, nên các kết quả dưới đây là trạng thái trên bản ghi Content.

| Hậu tố | Content / reconciliation | Dấu hiệu và kết luận |
| --- | --- | --- |
| `a194ee` | PUBLISHING / NEEDS_MANUAL_REVIEW | Có ghi chú. Thiếu Buffer ID, Facebook ID/URL và thời điểm đăng. Backend trả `RECONCILIATION_REQUIRED`. Chưa xác định outcome provider. |
| `236acf` | PUBLISHED / NEEDS_MANUAL_REVIEW | Có Facebook ID và thời điểm đăng trong DB, thiếu Buffer ID/URL. Backend trả `ALREADY_PUBLISHED`. Chưa đối chiếu bằng chứng provider. |
| `ce3cb8` | PUBLISHED / PENDING | Có cả hai ID, URL và thời điểm đăng. Backend trả `ALREADY_PUBLISHED`, metadata đối soát còn PENDING. |

Có một bài PUBLISHING, đồng thời thuộc hai bản ghi NEEDS_MANUAL_REVIEW. Có thêm một bản ghi PUBLISHED/PENDING. Giữ nguyên trạng thái và claim. Khi có quyền đọc execution tương ứng, đối chiếu execution ID, thời điểm và outcome callback bằng metadata đã lọc.

## So sánh repo và phạm vi cập nhật

HTTP 200, số liệu runtime và kết quả so sánh dưới đây do người vận hành cung cấp từ lần chạy authenticated preflight. Candidate sinh ra từ lần chạy đó đã được kiểm tra độc lập trên host.

| Workflow | ID | Revision báo cáo | Active / node | Phạm vi |
| --- | --- | --- | --- | --- |
| WF01 | `kiuN7V4G2ajyIsqY` | `011eac60-63cd-4b28-b239-60f4eda723cc` | true / 14 | Chỉ đọc draft và published. |
| WF02 | `lvcEjxZtw2D4fA2Q` | `024ce5e6-3182-4ecd-bd36-cd48ba3a7d74` | true / 13 | Chỉ đọc draft và published. |
| WF03 Dynamic | `sb3fWNQ16evIvHbv` | `3e5fab6f-85f1-419b-abf9-2750e2cb3103` | false / 24 | Đích duy nhất của candidate, giữ unpublished. |
| Hai WF03 Automatic legacy | — | — | Inactive theo phạm vi bàn giao | Không gọi API của hai mục này. |

- **WF01** — mọi trường so sánh đều khớp. Giữ nguyên runtime.
- **WF02** — `sameTriggers=false`. So sánh trigger gồm loại node, cờ disabled và parameters. Export có delta Basic Auth, tiêu đề và mô tả form. Đây là các trường có thể tạo ra kết quả false. Báo cáo đã lọc chưa xác định chính xác trường khác ở runtime. Đây là điểm chưa xác minh riêng của WF02, giữ workflow active và ngoài PUT.
- **WF03 connections** — preflight đã hợp nhất hai nhánh lỗi đối soát khác giữa export cũ và mới. Candidate so với export mới chỉ khác cạnh true của `Check Publishing Mode`, đã được ngắt có chủ đích. Chưa có dấu hiệu drift graph ngoài phạm vi helper.
- **WF03 credential references** — candidate giữ ID tham chiếu Header Auth từ runtime cho webhook, hai node log và bốn node LIVE/callback. Export repo đã lọc bỏ các reference này. Đã kiểm tra sự hiện diện và shape của reference, chưa kiểm tra khả năng giải mã hoặc quyền ở provider. Guard ghép lại từ GET ngay trước cập nhật để so chính xác mapping runtime.
- **WF03 URL** — hai node log dùng URL Docker cố định `http://backend:3000/api/publishing-logs`, tương đương expression dùng cùng API base trong export. Đã xác minh base `http://backend:3000/api`, path và webhook ID khớp export. Provider URL được giữ trong node ngoài đường đi từ webhook.

## Chạy preflight chỉ đọc

```bash
cd ~/social-media-automation && ./scripts/phase03_1_workflow_sync.py
```

[Helper](../scripts/phase03_1_workflow_sync.py) đọc API key n8n từ `/dev/tty` khi echo đã tắt và khôi phục terminal sau khi đọc. Key nằm trong bộ nhớ của tiến trình. Helper kết nối trực tiếp `127.0.0.1:15678` bằng GET, không theo redirect và không dùng proxy. Dùng API key đã được cấp quyền đọc. Helper chỉ in ID/revision, activation, số node, cờ so sánh và đường dẫn/hash candidate.

Helper đối chiếu draft ba ID, đọc riêng revision đang publish của WF01/WF02 và kiểm tra Swagger cùng instance. Swagger local `1.1.1` xác nhận GET draft/version, schema cập nhật và `publishIfActive=false`. Phiên Codex đã kiểm thử trọn luồng GET với response workflow fixture và Swagger local thật. Đây là bằng chứng tương thích contract. Chưa có HTTP PUT hoặc xác minh quyền ghi.

Nếu PASS, helper ghi `wf03.draft.put.json` mode `0600` trong thư mục tạm `0700`. File có thể chứa cấu hình runtime, chỉ giữ tại host. Chỉ chia sẻ dòng kết quả đã lọc. Nếu báo BLOCKED vì revision, URL, parameter drift, pinned data hoặc error workflow, đối chiếu riêng trước khi tạo candidate. WF03 tiếp tục unpublished.

## Candidate và guarded draft update đã chuẩn bị trước sự cố

1. Dùng runtime draft làm nền, ghép đúng delta từ export lịch sử và candidate đã rà theo node name/type. Giữ node ID, path và webhook ID, credential reference, URL runtime đã xác minh, channel provider, settings, groups và static data. Tag, quyền sở hữu và activation nằm ngoài payload.
2. Đặt mode cố định `SIMULATION` rồi **ngắt cạnh nhánh LIVE** ở mode gate. Giữ các node LIVE và cấu hình hiện có cho việc rà soát sau. Candidate chỉ có đường HTTP tới GET content và POST simulation log trên Backend. Provider, claim và callback cập nhật published nằm ngoài đường đi từ webhook. Helper chặn graph có đường ngoài phạm vi hoặc có error workflow/pinned data chưa đối chiếu.
3. Quyền ghi draft là cổng kế tiếp. Đích được xác minh qua Swagger là `PUT /api/v1/workflows/sb3fWNQ16evIvHbv?publishIfActive=false`. Sau phê duyệt riêng, đọc lại revision và trạng thái unpublished ngay trước PUT, so hash file với bản đã rà và giữ cửa sổ không có người khác chỉnh draft. Sau khi ghi, GET đúng ID và xác nhận `activeVersionId=null`. Publication yêu cầu phê duyệt riêng và một revision đã qua nghiệm thu n8n cô lập. Hai WF03 legacy tiếp tục inactive.

Candidate thực tế là `/tmp/sma-wf03-preflight-jdbdrkdr/wf03.draft.put.json`. Đã kiểm tra file thường mode `0600`, thư mục mode `0700` và SHA-256 `d806aea5b3a4943e2a0356025339445fdb38e31aaed531e4b9c20f8db9badf56`. Một trigger bật đi tới 16 node. Ba HTTP node tới được gồm GET content và hai POST publishing log nội bộ. Các node claim, Buffer/Facebook và cập nhật published state đều ngoài tập đó, kể cả nếu IF mode trả nhánh LIVE.

Lệnh ghi draft cũ đã được người vận hành chạy một lần và không còn là bước thực hiện hiện tại. Dùng duy nhất lệnh chẩn đoán GET ở đầu runbook.

Helper nhập key ẩn qua `/dev/tty`, dùng Swagger để kiểm tra payload, dựng lại candidate từ WF03 hiện tại, rồi yêu cầu gõ đúng `UPDATE sb3fWNQ16evIvHbv`. Sau xác nhận, helper lưu snapshot rollback `0600` dưới thư mục riêng `0700`, kiểm tra SHA-256 lần nữa, GET cùng ID/revision và yêu cầu `activeVersionId=null` cùng toàn bộ draft ban đầu bất biến. Chỉ tiếp đó mới gửi đúng một PUT. Giữ người khác ngoài phiên chỉnh draft trong cửa sổ này vì GET cuối và PUT là hai request riêng.

GET sau PUT phải khớp payload, revision mới trong phản hồi, trạng thái unpublished cùng tag/folder/quyền chia sẻ đã quan sát. Nếu mất phản hồi hoặc có sai lệch, dùng snapshot để đối chiếu, giữ WF03 unpublished và dừng. Helper không tự retry hoặc rollback. Snapshot là cấu hình nhạy cảm cần giữ riêng. Publish là phê duyệt riêng.

Export LIVE-capable được giữ riêng tại [WF03-Dynamic-Fanpage-Publishing.json](../n8n_workflow/WF03-Dynamic-Fanpage-Publishing.json). SHA-256 vẫn là `18aabc1509f77a2315c9623a79b1fe68128ea0d6ec1d1c72e25418da8228d92f`. Candidate SIMULATION-only không ghi đè export.

## Nghiệm thu sau phê duyệt

| Ca | Điều kiện PASS | Hiện tại |
| --- | --- | --- |
| A1 đọc hệ thống | Health 200, nội dung baseline còn nguyên, response có eligibility/revision | PASS cho GET và 16 bản ghi hiện đọc được. Đối chiếu ID baseline sau cutover là NOT VERIFIED. |
| A2 bảo toàn workflow | Preflight và candidate khớp định danh, bảo toàn mapping runtime và xử lý các delta đã biết | PASS từ preflight người vận hành và kiểm tra file candidate. WF02 vẫn chờ xác định chính xác trường trigger khác nếu mở phạm vi của nó. |
| A3 medical policy | Fixture không có verified revision bị 409, credential sai bị từ chối, UI trả đúng lý do | PASS trong regression cô lập Phase 03. Runtime n8n/Next đầy đủ NOT VERIFIED. |
| A4 SIMULATION trên n8n cô lập | Dùng bản sao cùng version n8n và DB fixture riêng, chỉ gắn credential test. Cho phép mạng tới Backend fixture và provider stub. Payload thử chứa LIVE vẫn chỉ ghi SIMULATED. Số lượt callback publish/claim và provider bằng 0. ID, timestamp và content status giữ nguyên. | PASS cho T031-01 chạy đúng graph candidate của người vận hành qua fixture. Engine n8n NOT VERIFIED. |
| A5 competition/callback | Chỉ thử nhánh LIVE trên bản sao cô lập với provider stub. Hai claim chỉ một request vào stub. Timeout hoặc callback fail giữ claim và không resend. | PASS cho MongoDB + graph fixture. Runtime n8n NOT VERIFIED. |
| A6 cutover | Revision chỉ định đúng, WF03 giữ unpublished cho đến cửa publish riêng, hai legacy giữ inactive. Ca kiểm tra bản deployed không dùng bài thật. | NOT VERIFIED. |

**Cổng hiện tại** chờ phê duyệt ghi candidate mới vào draft WF03. Lệnh cũ và candidate cũ là bằng chứng sự cố. Publish, chạy workflow runtime và rollback nằm ngoài phạm vi.

## Nghiệm thu engine cô lập bổ sung

`scripts/test_wf03_n8n_engine.py PATH_N8N PATH_CANDIDATE SHA256` xác minh checksum và graph trước khi tạo workflow ID riêng trên n8n 2.46.7 với SQLite tạm. Mọi đích HTTP được chuyển về stub loopback. PASS với một log SIMULATED và 0 request claim/publish/provider khi gọi webhook với payload LIVE. Bằng chứng này áp dụng cho engine cô lập. Trạng thái cập nhật draft trên n8n đích tiếp tục chờ bằng chứng hậu kiểm có xác thực.
