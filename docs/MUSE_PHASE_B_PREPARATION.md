# Muse Integration — Phase B: chuẩn bị kết nối ngoài

Ngày rà soát: 2026-12-04. Phạm vi là chuẩn bị nguồn và quy trình. Không khởi chạy container, không gọi Muse, không bật tunnel, không import/chạy workflow runtime, không gửi nội dung ra publisher.

## 1. Kết luận

**Có thể chuẩn bị isolated stack; chưa sẵn sàng gửi request Muse thật.** PoC Phase A source nằm tại commit `0c068a3f4cbe1eab9912c119d2de5f28d740fc2a`; nhánh `codex/mvp-development`, remote `origin` trỏ repository đã được owner chỉ định. Worktree trước Phase B có `scripts/test_mvp_n8n.py` untracked và được giữ nguyên.

Git hiện tại: nhánh development đúng, local/remote cùng commit Phase A trước khi có các thay đổi chuẩn bị Phase B. Không đọc hoặc hiển thị environment secret.

### Runtime

- `cloudflared`: **NOT INSTALLED** (`command -v cloudflared` không tìm thấy binary).
- Docker socket: **BLOCKED**. Lệnh chỉ đọc `docker ps --format ...` trả `permission denied` với `/var/run/docker.sock`; không thử sudo.
- Do đó trạng thái container hiện tại, health, image ID, volume mapping và việc các service đang hoạt động **NOT VERIFIED trong lượt này**. Thông tin cũ về Backend Healthy, Frontend localhost và WF03 unpublished là bằng chứng operator-confirmed trước đây, không xác nhận trạng thái hiện tại.
- Một lệnh cần operator chạy ở cổng tiếp theo nằm ở cuối câu trả lời. Đây là inventory-only, không thay đổi container.

## 2. Rà soát PoC source

| Hạng mục | Hiện trạng source | Đánh giá Phase B |
|---|---|---|
| Feature flag | `MUSE_POC_ENABLED`; isolated overlay bật riêng | PASS source |
| Authentication | Bearer token SHA-256 + timing-safe compare; `INTERNAL_API_KEY` cho service API | PASS source; credential Muse chưa được thử |
| Claim | Atomic `findOneAndUpdate` từ PENDING; UUID claim; không reclaim PROCESSING | PASS source |
| Result | Chỉ claimant hiện tại; duplicate/stale bị 409; failure lưu FAILED | PASS source |
| Upload | 12 MiB ảnh, 100 MiB video; parser tối đa 100 MiB; tên random, file 0600, thư mục 0700 | PASS source |
| Image check | Kiểm chữ ký PNG/JPEG/WebP; chưa decode ảnh | Cần B2 decode test |
| Video check | Chỉ kiểm chuỗi `ftyp` MP4; không chứng minh container hợp lệ hoặc decode được | B3 bắt buộc ffprobe + decode; source upload validation hiện còn yếu |
| Storage | `MEDIA_ROOT/muse-poc/<jobId>`; isolated overlay có volume riêng | PASS cấu hình; chưa mount runtime |
| Gateway | Chỉ POST claim/result/fail/upload theo UUID; bỏ qua GET/create; profile riêng và bind 127.0.0.1 | PASS source; chưa chạy |
| Publishing | Muse module không gọi Buffer/Facebook, không tạo Content/PublishingLog | PASS source |
| WF05 | Inactive export; một job mỗi run, một lần đợi 60 giây, GET status/result; không credential IDs runtime | PASS tĩnh; cần map credential trong n8n test |

WF05 ghi lại `result`, `media`, `error` ở output. Nó chỉ kiểm tra trạng thái một lần sau 60 giây; nếu còn PROCESSING, không tự tạo lại job. Khi đó dùng internal GET có kiểm soát để theo dõi job cũ; không nhấn chạy workflow lần nữa như một retry.

### Thay đổi để tách test khỏi production

`infrastructure/compose.muse-poc-test.yaml` tạo project/network/volumes riêng:

- MongoDB test, Backend test và media volume test; không có port publish cho MongoDB hoặc Backend.
- n8n test dùng SQLite volume riêng, UI chỉ bind loopback port 15679, profile `workflow`.
- Gateway chỉ bind loopback port 13002, profile `external`; chỉ service này được Quick Tunnel trỏ tới.
- Network `internal: true`; không dùng volumes production và không sửa `infrastructure/compose.yaml` production.

Đã tạo local secret files cho test environment bằng `scripts/prepare_muse_poc_test_env.sh`. Files đều mode 0600, bị gitignore; token agent 256-bit nằm trong file riêng và Backend chỉ nhận hash. Hash đối chiếu đúng, giá trị không được in. Các container chưa chạy. Không commit hai file secret.

Compose resolved-config validation **PASS** trong bộ nhớ: Backend/Mongo không publish ports; n8n/Gateway chỉ `127.0.0.1`; volumes có prefix project test; network internal; Backend env chỉ có token hash. Docker daemon chưa được hỏi để tạo service.

## 3. Muse credentials và outbound connectivity

Tài liệu công khai hiện hành của Meta mô tả **Muse Connector Platform**: credentials/API key cần được cung cấp qua secure flow; connector cần nộp thông tin, business verification, test account và trải qua security/review trước khi được discoverable. Tài liệu công khai không xác nhận tài khoản Muse cá nhân có thể khai báo tùy ý một HTTP connector có Bearer credential, cũng không xác nhận custom connector hỗ trợ multipart upload từ scheduled agent. Vì vậy:

- An toàn nhập/lưu Bearer credential trong đúng tài khoản Muse và khả năng gửi multipart: **BLOCKED/UNKNOWN**, cần operator xác nhận trong UI/plan hoặc quyền truy cập connector chính thức.
- Không đưa token vào prompt/chat, URL, script arguments hoặc workflow export. Chỉ dùng secure credential field nếu Muse thực sự cung cấp và hỗ trợ cho endpoint này.
- Nếu không có credential field an toàn hoặc multipart, dừng B1–B3 integration; không chuyển auth sang query parameter, Basic auth yếu, public unauthenticated route hay browser automation.
- Meta Connector Platform có quy trình submit/review; đạt hướng dẫn không đồng nghĩa được chấp thuận. Xem [Muse Connector Guidelines](https://platform.muse.ai/docs).

## 4. Quick Tunnel

Quick Tunnel miễn phí/tạm thời, không cần account/domain, URL `trycloudflare.com` sống theo process. Ai biết URL có thể truy cập; 200 request đồng thời, không SSE, không SLA và hostname đổi sau mỗi lần chạy. Email OTP cần interactive browser nên không phù hợp cho non-interactive API polling agent. Nguồn: [Cloudflare Quick Tunnels](https://developers.cloudflare.com/tunnel/get-started/quick-tunnels/) và [email protection announcement](https://developers.cloudflare.com/changelog/post/2026-10-02-protected-quick-tunnels/).

Nếu operator cho phép external connection sau khi xác nhận Muse auth/multipart, chỉ tunnel gateway test:

```bash
cloudflared tunnel --url http://127.0.0.1:13002
```

Không dùng `--allowed-mail` cho Muse HTTP client; nó đòi trình duyệt tương tác. Bearer token scoped và gateway allowlist là bắt buộc. Lệnh tunnel chưa chạy; `cloudflared` cần được operator cài/cho phép riêng.

## 5. Local test startup runbook (chưa chạy)

Secret setup đã chuẩn bị ở local, không cần tạo lại. Sau khi kiểm tra Docker inventory và có operator approval cho local service creation:

```bash
docker compose --project-name sma-muse-poc-test --env-file infrastructure/.env.muse-poc-test -f infrastructure/compose.muse-poc-test.yaml up -d --build mongodb backend
```

Backend test chỉ dùng MongoDB test và media volume test. Chờ health trước khi làm bước kế tiếp. Khi cần B5, thêm n8n cô lập:

```bash
docker compose --project-name sma-muse-poc-test --profile workflow --env-file infrastructure/.env.muse-poc-test -f infrastructure/compose.muse-poc-test.yaml up -d n8n
```

Vào `http://127.0.0.1:15679`; tạo user local test và credential HTTP Header Auth riêng (`x-api-key` = internal test key). Import WF05, map hai HTTP Request node sang test credential. Không import WF01–WF04, không activate WF05; chỉ manual execute sau khi phê duyệt test.

Gateway chỉ cần bật sau khi external test được duyệt:

```bash
docker compose --project-name sma-muse-poc-test --profile external --env-file infrastructure/.env.muse-poc-test -f infrastructure/compose.muse-poc-test.yaml up -d muse-gateway
```

Các lệnh trên là runbook chuẩn bị; chưa được thực thi. Chúng tạo service/image/volume **mới** trong Compose project riêng, không recreate production services.

## 6. External test cases

| Case | Thao tác | PASS criteria |
|---|---|---|
| B1 ARTICLE | Một job, 300–500 từ tiếng Việt, title/body/3–5 hashtags; submit JSON | Status COMPLETED; word count và JSON fields đúng; result đọc lại được; không Content/publish log |
| B2 ARTICLE_WITH_IMAGE | Một bài tổng hợp + một hình minh họa do Muse tạo; multipart | HTTP 201; image MIME/signature đúng; file tải được; `ffmpeg -v error -i IMAGE -f null -` exit 0; mở được ảnh và kích thước hợp lý |
| B3 VIDEO | ~30s, 9:16, mục tiêu 1080×1920, tối đa 4 visual, narration tiếng Việt, subtitle burned-in, MP4 ≤100 MiB | ffprobe xác nhận duration/dimension/video+audio streams; `ffmpeg -v error -i VIDEO -f null -` exit 0; frame kiểm tra bằng mắt xác nhận subtitle/narration phù hợp; status COMPLETED |
| B4 CRON | Chỉ sau manual B1–B3; chuẩn bị đúng một lịch chạy, một job tối đa/run | Không tạo schedule thật trong Phase này. Ghi quota trước/sau từ Muse UI; không có API quota trong PoC |
| B5 N8N | WF05 test instance, internal test credential, ARTICLE synthetic | Một lần chạy tạo một `jobId`, Muse claimant hoàn tất, GET trả result/media; không publishing. Workflow runtime chưa import hoặc chạy |

Backend image cài `ffmpeg` (kèm `ffprobe`) trong Dockerfile. Trong test container lấy filename từ metadata đã lọc và dùng path dưới `/app/var/media/muse-poc/<jobId>/<filename>`:

```bash
docker compose --project-name sma-muse-poc-test --env-file infrastructure/.env.muse-poc-test -f infrastructure/compose.muse-poc-test.yaml exec -T backend ffprobe -v error -select_streams v:0 -show_entries stream=codec_name,width,height,avg_frame_rate -show_entries format=duration -of json /app/var/media/muse-poc/<JOB_ID>/<FILE>.mp4
docker compose --project-name sma-muse-poc-test --env-file infrastructure/.env.muse-poc-test -f infrastructure/compose.muse-poc-test.yaml exec -T backend ffmpeg -v error -i /app/var/media/muse-poc/<JOB_ID>/<FILE>.mp4 -f null -
```

Không coi `ftyp` đơn lẻ là video PASS. B2 dùng lệnh ffmpeg tương tự với đường dẫn ảnh. Lưu ý file/video phải synthetic, không có người nhận diện hoặc dữ liệu bệnh nhân.

## 7. Muse prompt cho external test

Chỉ sử dụng nếu Muse có secure saved connector credential hỗ trợ HTTP Bearer. Dùng một request/run và tối đa một job:

> Bạn đang thực hiện một lần thử nghiệm tổng hợp. Mỗi lần chạy chỉ claim tối đa một job. Dùng endpoint HTTPS được operator nhập trong cấu hình connector; không sửa host/path. Claim bằng `POST /api/muse/jobs/claim`, header `Authorization: Bearer` lấy từ secure credential field; body JSON `{"type":"ARTICLE"}` (hoặc type được operator chỉ định). Không ghi hoặc nhắc lại credential.
>
> Nếu response là `{"job":null}`, dừng và báo queue rỗng. Nếu có job, lưu chính xác `jobId` và `claimId` của chính job đó. Không claim job khác trong cùng một lần chạy. Làm theo topic/prompt/context của job, chỉ dùng dữ liệu tổng hợp và không bịa nguồn y tế.
>
> Với `ARTICLE`, hoàn tất bằng `POST /api/muse/jobs/{jobId}/result`, JSON `{"claimId":"<claimId>","result":{"title":"...","body":"...","hashtags":["#..."]}}`. Bài test B1 dài khoảng 300–500 từ tiếng Việt.
>
> Với `ARTICLE_WITH_IMAGE` hoặc `VIDEO`, gửi `POST /api/muse/jobs/{jobId}/upload` dạng `multipart/form-data`, gồm field `claimId`, field `result` là chuỗi JSON, và field `file`. Ảnh chỉ PNG/JPEG/WebP, tối đa 12 MiB; video MP4 tối đa 100 MiB. Video B3 mục tiêu 30 giây, dọc 9:16, 1080×1920, tối đa bốn hình minh họa, lời thoại tiếng Việt và phụ đề burned-in. Không tuyên bố file hợp lệ trước khi nhận HTTP 201; operator sẽ ffprobe và decode độc lập.
>
> Nếu có lỗi có thể xác định và job vẫn đang claim, dùng `POST /api/muse/jobs/{jobId}/fail` với đúng claimId, mã ngắn và message không chứa credential. Nếu request upload/result hết thời gian hoặc không rõ Backend đã nhận hay chưa, không retry và không claim lại; dừng, ghi nhận jobId đã che bớt và yêu cầu operator đối soát. Không gọi API khác, không đăng/publish, không truy cập Facebook, Buffer, n8n admin, MongoDB hoặc Backend internal routes.

Prompt nêu đúng contract Backend nhưng không chứng minh Muse có công cụ HTTP/custom connector hoặc multipart capability. Nếu không có secure credential, không thực thi prompt.

## 8. Shutdown và cleanup

1. Nếu tunnel đã được phê duyệt/chạy, `Ctrl-C` process `cloudflared` trước.
2. Dừng gateway riêng rồi các service cô lập:

```bash
docker compose --project-name sma-muse-poc-test --profile workflow --profile external --env-file infrastructure/.env.muse-poc-test -f infrastructure/compose.muse-poc-test.yaml stop muse-gateway n8n backend mongodb
```

Không dùng `down -v`, không xóa volume. Token/env files vẫn được giữ mode 0600 cho tới khi owner yêu cầu cleanup. Xóa secret files và volume test là thao tác destructive riêng, cần approval. Không dừng hoặc chỉnh Compose project production.

## 9. Bằng chứng Phase B hiện tại

- Secret generator shell syntax: PASS; đã tạo test env + token, mode 0600/hash-match PASS, không in giá trị.
- Isolated Compose resolved config: PASS (ports/volumes/network/hash được kiểm tra trong bộ nhớ, không in env); không khởi chạy service.
- Cloudflared availability: NOT INSTALLED.
- Docker runtime status/volume inventory: BLOCKED bởi socket permission.
- Muse custom connector/API key/multipart/scheduler/quota: UNKNOWN; cần kiểm tra tài khoản và capability thật.
- WF05/runtime tests, B1–B5 Muse: NOT RUN.
- Real publishing: NOT RUN by design.

**Cổng hiện tại:** xin operator chạy duy nhất lệnh inventory ở câu trả lời để xác nhận Docker services; chưa xin tạo container hay bật tunnel. Sau khi kiểm tra trạng thái Muse Connector credential/multipart trong tài khoản, mới đề xuất approval riêng cho local isolated services và external network.
