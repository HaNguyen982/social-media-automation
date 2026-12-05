# PHASE 03.1 — WF03 DRAFT ĐÃ CẬP NHẬT (OPERATOR-CONFIRMED)

## Trạng thái hiện tại

Người vận hành xác nhận guarded draft update đã thành công, revision `7b905ba6-e39a-4c8b-a113-0250e17a4f68`, WF03 vẫn unpublished. Không lặp PUT. Runtime engine chưa chạy workflow này; test engine fixture PASS. [Bằng chứng cập nhật](PHASE_03_1_WORKFLOW_SYNC.md)

## Bằng chứng n8n bổ sung sau triển khai

Người vận hành xác nhận GET có xác thực trả HTTP 200. WF01 `kiuN7V4G2ajyIsqY` đang active, revision `011eac60-63cd-4b28-b239-60f4eda723cc`, 14 node. WF02 `lvcEjxZtw2D4fA2Q` đang active, revision `024ce5e6-3182-4ecd-bd36-cd48ba3a7d74`, 13 node. WF03 Dynamic `sb3fWNQ16evIvHbv` đang unpublished, revision `3e5fab6f-85f1-419b-abf9-2750e2cb3103`, 24 node. Đây là bằng chứng do người vận hành cung cấp. [Preflight và cổng ghi draft](PHASE_03_1_WORKFLOW_SYNC.md)

Authenticated preflight tiếp theo đã PASS theo báo cáo của người vận hành. File candidate đã được kiểm tra độc lập về quyền, hash, schema và khả năng đi từ webhook tới log. **Cổng đang mở để xét phê duyệt là ghi draft WF03 bằng helper có xác nhận.** Các lệnh rebuild và thay đổi activation trong phần lịch sử bên dưới không thuộc thao tác này. Sau PUT phải GET, so revision/payload và xác nhận `activeVersionId=null`. Giữ snapshot rollback tại host để đối chiếu nếu PUT timeout hoặc kết quả khác kỳ vọng. [Lệnh guarded draft update](PHASE_03_1_WORKFLOW_SYNC.md#candidate-và-guarded-draft-update)

## Bằng chứng triển khai Backend/Frontend do người vận hành xác nhận

Người vận hành xác nhận image Backend và Frontend đã được build/cập nhật; Backend container ở trạng thái Healthy; Frontend phục vụ tại `127.0.0.1:13000`; Health API Backend HTTP 200; Contents API HTTP 200 với 16 bài. Các response có `publishingEligibility` và `contentRevision`; UI hiển thị đủ 16 bài, tách riêng AI assessment, editorial approval và medical verification. WF03 Dynamic vẫn unpublished; pending n8n executions bằng 0 trước deployment. Đây là bằng chứng người vận hành báo cáo, không phải phép đo Docker/API độc lập của phiên hiện tại. WF02 form, lịch runtime, provider thật và kết quả đăng không được suy ra từ các kiểm tra này.

Rollback được người vận hành báo cáo sẵn sàng: tag Backend/Frontend `pre-phase03`, MongoDB archive và n8n SQLite backup; SQLite integrity OK, backup chứa 5 workflow và 5 credentials. Chưa thực hiện rollback hoặc restore trong checkpoint này.

## Bằng chứng guarded WF03 draft update

Người vận hành xác nhận `PUT /api/v1/workflows/sb3fWNQ16evIvHbv` trả HTTP 200; revision draft `7b905ba6-e39a-4c8b-a113-0250e17a4f68`; payload khớp candidate SIMULATION-only và WF03 vẫn unpublished. Đây là bằng chứng do người vận hành cung cấp. Không lặp PUT hoặc thực thi runtime workflow.

Rollback snapshot: `/tmp/sma-wf03-rollback-mg0siohn/wf03.before.json`, SHA-256 `43970706c5e2b2ee5baf9766c8b6dbad20f8b5a9ef6a981f3251cd0ad19c5dc8`. Checksum và mode `0600` đã được xác minh read-only. Không rollback.

## Lệnh cutover Backend/Frontend đã chuẩn bị

Chưa chạy. Operator chỉ thực hiện trong maintenance window sau khi xác nhận hai tag rollback `social-media-automation-laptop-{backend,frontend}:pre-phase03` vẫn tồn tại. Lệnh chỉ build/recreate Backend và Frontend; `--no-deps` cùng danh sách service tường minh giữ MongoDB/n8n nguyên trạng. Không chạy workflow hoặc gọi Buffer/Facebook.

```bash
cd /home/hanguyen/social-media-automation && set -euo pipefail
dc=(sudo docker compose --env-file infrastructure/.env -f infrastructure/compose.yaml)
mongo_before="$("${dc[@]}" ps --all --quiet mongodb)"; n8n_before="$("${dc[@]}" ps --all --quiet n8n)"
test -n "$mongo_before" && test -n "$n8n_before"
sudo docker image inspect social-media-automation-laptop-backend:pre-phase03 >/dev/null
sudo docker image inspect social-media-automation-laptop-frontend:pre-phase03 >/dev/null
"${dc[@]}" build backend frontend
"${dc[@]}" up -d --no-deps --force-recreate backend frontend
for service in backend frontend; do id="$("${dc[@]}" ps --all --quiet "$service")"; test -n "$id"; for i in $(seq 1 30); do state="$(sudo docker inspect --format '{{if .State.Health}}{{.State.Health.Status}}{{else}}{{.State.Status}}{{end}}' "$id")"; test "$state" = healthy && break; test "$state" != unhealthy && test "$state" != exited; sleep 2; done; test "$(sudo docker inspect --format '{{if .State.Health}}{{.State.Health.Status}}{{else}}{{.State.Status}}{{end}}' "$id")" = healthy; done
test "$("${dc[@]}" ps --all --quiet mongodb)" = "$mongo_before"
test "$("${dc[@]}" ps --all --quiet n8n)" = "$n8n_before"
curl --fail --silent --show-error http://127.0.0.1:13000/login -o /dev/null
curl --fail --silent --show-error http://127.0.0.1:13000/api/backend/health -o /dev/null
"${dc[@]}" ps --all backend frontend mongodb n8n
```

Rollback nếu health gate lỗi: dừng publish và chạy `sudo docker image tag social-media-automation-laptop-backend:pre-phase03 social-media-automation-laptop-backend:latest` cùng lệnh tương ứng Frontend, sau đó `sudo docker compose --env-file infrastructure/.env -f infrastructure/compose.yaml up -d --no-deps --no-build --pull never --force-recreate backend frontend`. Không rollback MongoDB/n8n. Chưa xác minh Docker daemon trong phiên này; các lệnh cần quyền sudo của operator.

## Kiểm tra trước triển khai

| Kiểm tra | Kết quả |
| --- | --- |
| Frontend login, Backend health qua Next | HTTP 200, Backend health trả đúng dấu hiệu của controller. |
| Frontend → Backend → MongoDB | GET nội dung trạng thái APPROVED trả HTTP 200 và array có dữ liệu. Các bản ghi trả về chưa có cặp field Phase 03 `publishingEligibility` và `contentRevision`. Chỉ ghi kiểu dữ liệu và sự hiện diện của field. |
| n8n health và readiness | Cả hai HTTP 200. Phiên bản workflow đang publish chưa đối chiếu. |
| Compose | Đọc được bốn service và cấu hình khai báo volume `mongodb_data:/data/db`, `n8n_data:/home/node/.n8n`. Docker socket từ chối truy cập. Chưa xác nhận container ID, image ID, health trong Docker hay mapping thực tế. |
| Reviewer | Hai tên `MEDICAL_REVIEWER_ID`, `MEDICAL_REVIEWER_KEY_SHA256` đều vắng trong `infrastructure/.env` và Compose. Cần người đủ chuyên môn do chủ dự án chỉ định, cung cấp định danh và SHA-256 hex của một khóa cá nhân ngẫu nhiên ít nhất 32 ký tự qua cấu hình Backend riêng. Chế độ an toàn khi thiếu biến trả 503 cho xác minh. |
| Source và worktree | Backend tính eligibility, so fingerprint SHA-256 và snapshot khi claim. Reviewer ID đến từ cấu hình server. Callback mới khớp attempt ID, callback legacy giới hạn ở bản ghi thiếu attempt ID. Graph SIMULATION chỉ đến log, nhánh callback lỗi đọc lại rồi giữ claim hoặc chuyển đối soát. Bản ghi cũ đọc được trong test Phase 03 và qua API hiện tại. Checksum hai diff Frontend và năm tệp Docker/Compose có trước vẫn khớp. |

Chưa thấy lỗi chặn mới trong source đã rà. **Rủi ro cutover vẫn chặn triển khai.** Export WF03 lịch sử dùng LIVE và gửi claim thiếu `contentRevision`, callback thiếu `publishingAttemptId`. Export mới mặc định SIMULATION và cần hợp đồng Backend mới. Kết quả so sánh này chỉ áp dụng cho export. Nếu workflow cũ đã claim trước chuyển đổi, execution có thể tới Buffer dù Backend đã đổi. Cần cửa sổ bảo trì có kiểm tra execution trước khi chuyển đổi. [Eligibility](../backend/src/contents/publishing-eligibility.ts#L51) · [Claim](../backend/src/contents/contents.service.ts#L199) · [WF03](../n8n_workflow/WF03-Dynamic-Fanpage-Publishing.json#L189)

## Cổng phê duyệt đầu tiên

Chỉ chạy các lệnh sudo đọc bên dưới khi người dùng chấp thuận. Chạy từ root repository. Lệnh inspect chỉ xuất các field định danh, health và volume đã chọn.

```bash
sudo docker compose --env-file infrastructure/.env -f infrastructure/compose.yaml ps --all
ids="$(sudo docker compose --env-file infrastructure/.env -f infrastructure/compose.yaml ps --all --quiet)"
test -n "$ids" &&
  sudo docker inspect --format '{{.Name}} id={{.Id}} image={{.Image}} state={{.State.Status}} health={{if .State.Health}}{{.State.Health.Status}}{{else}}none{{end}}{{range .Mounts}} mount={{.Type}}:{{.Name}}:{{.Destination}}{{end}}' $ids
```

Ghi lại đúng bốn container, image ID Backend/Frontend, container ID và volume names của MongoDB/n8n. So sánh ID/mapping trước và sau. Thiếu một container, sai project, mount khác kỳ vọng hoặc thiếu image local thì dừng để xác minh. Không dùng Docker inspect toàn bộ hay in Compose config đã resolve.

Lượt chạy sau khi được phê duyệt dừng ở xác thực sudo. Phiên thực thi không có terminal để sudo hỏi mật khẩu và Docker chưa nhận lệnh. Người vận hành có thể chạy khối lệnh trên trong terminal đã xác thực và chuyển lại phần output đã giới hạn field. Sau khi có image ID Backend và Frontend, xác nhận image còn local bằng `sudo docker image inspect --format '{{.Id}}' <IMAGE_ID_BACKEND> <IMAGE_ID_FRONTEND>` trước khi phê duyệt thay đổi. Bước gắn tag rollback thuộc cửa sổ triển khai.

## Điều kiện và lệnh triển khai sau các phê duyệt riêng

1. Dùng phiên n8n được cấp quyền để đối chiếu bản **đang publish** và draft của cả năm workflow theo ID, revision, trigger/path, activation, mapping credential, mode và URL nội bộ. Lưu bản export đã lọc và revision. Bảo toàn draft đang chỉnh. Kiểm tra backup MongoDB/n8n hiện có và khả năng đọc lại. Chưa xác nhận được các bước này thì chưa cutover.
2. Trong cửa sổ bảo trì được duyệt, dừng tiếp nhận yêu cầu publish, lịch và đường chạy tay có thể gửi provider. Ghi activation state ban đầu. Dùng n8n để xác nhận các execution publish đang chạy, queued, waiting hoặc chờ retry đã kết thúc hoặc được xử lý an toàn. Đối soát claim cũ đang dở và giữ khóa của bài chưa rõ kết quả. Nếu chưa chứng minh luồng cũ đã ngừng gửi, giữ maintenance và chưa thay service.
3. Xác minh rollback trước khi build bằng cách lưu immutable image IDs và gắn tag rollback cho đúng hai image. Khối dưới đây chạy trong một shell sau khi có quyền thay đổi Docker. Tệp override tạm chỉ chứa tên image.

```bash
set -euo pipefail
dc=(sudo docker compose --env-file infrastructure/.env -f infrastructure/compose.yaml)
backend_cid="$("${dc[@]}" ps --quiet backend)"
frontend_cid="$("${dc[@]}" ps --quiet frontend)"
test -n "$backend_cid" && test -n "$frontend_cid"
backend_image="$(sudo docker inspect --format '{{.Image}}' "$backend_cid")"
frontend_image="$(sudo docker inspect --format '{{.Image}}' "$frontend_cid")"
stamp="$(date -u +%Y%m%dT%H%M%SZ)"
rollback_dir="$(mktemp -d /tmp/sma-phase031-rollback.XXXXXX)"
rollback_file="$rollback_dir/compose.rollback.yaml"
sudo docker image tag "$backend_image" "sma-phase031-rollback-backend:$stamp"
sudo docker image tag "$frontend_image" "sma-phase031-rollback-frontend:$stamp"
test "$(sudo docker image inspect --format '{{.Id}}' "sma-phase031-rollback-backend:$stamp")" = "$backend_image"
test "$(sudo docker image inspect --format '{{.Id}}' "sma-phase031-rollback-frontend:$stamp")" = "$frontend_image"
printf 'services:\n  backend:\n    image: sma-phase031-rollback-backend:%s\n  frontend:\n    image: sma-phase031-rollback-frontend:%s\n' "$stamp" "$stamp" > "$rollback_file"
printf 'Rollback override: %s\n' "$rollback_file"

"${dc[@]}" build backend frontend
"${dc[@]}" up -d --no-deps --no-build --force-recreate backend frontend
"${dc[@]}" ps --all
```

Khối trên dùng cấu hình hiện hành với reviewer chưa cấp, giữ cổng xác minh đóng. Nếu đã được chỉ định và phê duyệt cấu hình reviewer, dùng override được cấp riêng theo hướng dẫn Phase 03 và thêm `-f "$PHASE03_OVERRIDE_FILE"` vào mảng `dc` trước khi build/up. Lưu mapping/config trước triển khai để rollback. MongoDB và n8n giữ container/volume hiện có. [Override reviewer](PHASE_03_REPORT.md#triển-khai-an-toàn-sau-khi-có-phê-duyệt-riêng)

Người phụ trách bảo trì ghi giờ đóng tuyến, revision và activation state trước khi đóng, cùng xác nhận đã kiểm tra cả webhook, lịch và chạy tay. Đối chiếu execution đang chạy hoặc chờ với các claim `PUBLISHING/PENDING`. Nếu còn kết quả mơ hồ, ghi nhận để đối soát và giữ claim. Chỉ cho phép rebuild khi đã xác minh image rollback và các execution cũ không còn khả năng gửi provider. Chỉ mở lại tuyến sau khi bản đang phục vụ được đối chiếu đúng revision và đã kiểm thử SIMULATION trên fixture cô lập. Nếu một cổng thất bại, giữ tuyến đóng và dùng quy trình rollback đã duyệt.

## Cập nhật workflow và mở lại tuyến SIMULATION

- **WF03 Dynamic** — lấy draft của đúng ID từ phiên bản runtime đã đối chiếu. Giữ webhook path, Header Auth, credential mapping, target Backend nội bộ, routing hiện có và các cấu hình chưa liên quan. Chỉ áp dụng hợp đồng mới vào các node webhook validate/prepare, Get/Validate Dynamic Content, claim, provider mapping, update published, read-after-error, mark manual review và log. Webhook/claim mang `contentRevision`, provider lấy nội dung từ claim, các callback mới mang `publishingAttemptId`. Success của lần đọc lại phải khớp cả Facebook ID và Buffer ID. Nhánh false/error chuyển manual review. Đặt mode rõ ràng là SIMULATION trước khi publish. Giữ thông tin đích LIVE trong bản sao config đã bảo vệ, chưa sử dụng trong đợt này.
- **WF01/WF02** — hợp đồng tạo bài và duyệt biên tập cũ vẫn tồn tại trong Backend mới. Giữ node URL Backend, Ollama, credential và dữ liệu riêng thực tế. Kiểm tra payload và phạm vi xác thực form. Chỉ cập nhật các câu chữ về duyệt biên tập hoặc bật Basic Auth nếu cần và mapping credential đã được người vận hành phê duyệt. Giữ hai bản WF03 Automatic inactive nếu inventory xác nhận trạng thái đó.
- **Cutover** — trước tiên chạy bản sao được duyệt trong môi trường cô lập với SIMULATION hoặc stub. Sau kiểm tra và phê duyệt **publish** riêng, publish draft đúng ID và xác nhận version đang phục vụ, trả activation về trạng thái kiểm kê. Kiểm tra graph SIMULATION không có cạnh tới claim hoặc provider. Chỉ mở lại tuyến publish ở SIMULATION, sau khi xác minh không còn đường vào phiên bản LIVE cũ.

## Rollback và nghiệm thu

Giữ luồng publish đóng khi rollback. Nếu đã đổi workflow, phục hồi revision/draft đã lưu theo đúng workflow ID sau phê duyệt riêng, giữ trigger publish tắt hoặc SIMULATION. Backend cũ có policy y khoa cũ, do đó để LIVE đóng sau rollback.

```bash
sudo docker compose --env-file infrastructure/.env -f infrastructure/compose.yaml -f "$rollback_file" +  up -d --no-deps --no-build --pull never --force-recreate backend frontend
sudo docker compose --env-file infrastructure/.env -f infrastructure/compose.yaml ps --all
```

Sau triển khai hoặc rollback, kiểm tra Backend health qua Frontend, login, truy vấn Mongo và đối chiếu danh sách ID nội dung trước/sau trong phiên riêng, chỉ ghi số lượng khớp. Xác nhận MongoDB/n8n vẫn dùng đúng container và volumes. Trên fixture cô lập, kiểm tra duyệt biên tập, chặn khi thiếu xác minh và sai quyền, lý do trên UI, webhook SIMULATION, log và hai claim đồng thời với provider stub. Kiểm tra đường publish thật vẫn đóng. Ghi kết quả thực tế theo 12 điểm của Phase 03.1. Hiện tất cả ca **sau triển khai** đều NOT RUN, gồm kiểm tra sau cutover về dữ liệu và không trùng. Xác minh thật BLOCKED và đăng thật NOT RUN.
