# Muse Integration — Phase B: chuẩn bị kết nối ngoài

Ngày rà soát: 2026-12-04. Phạm vi là chuẩn bị nguồn và quy trình. Không khởi chạy container, không gọi Muse, không bật tunnel, không import/chạy workflow runtime, không gửi nội dung ra publisher.

## 1. Kết luận

**Có thể chuẩn bị isolated stack; chưa sẵn sàng gửi request Muse thật.** PoC Phase A source nằm tại commit `0c068a3f4cbe1eab9912c119d2de5f28d740fc2a`; nhánh `codex/mvp-development`, remote `origin` trỏ repository đã được owner chỉ định. Worktree trước Phase B có `scripts/test_mvp_n8n.py` untracked và được giữ nguyên.

Git hiện tại: nhánh development đúng, local/remote cùng commit Phase A trước khi có các thay đổi chuẩn bị Phase B. Không đọc hoặc hiển thị environment secret.

### Runtime

- `cloudflared`: **NOT INSTALLED** (`command -v cloudflared` không tìm thấy binary).
- Docker socket: **BLOCKED**. Lệnh chỉ đọc `docker ps --format ...` trả `permission denied` với `/var/run/docker.sock`; không thử sudo.
- Do đó trạng thái container hiện tại, health, image ID, volume mapping và việc các service đang hoạt động **NOT VERIFIED trong lượt này**. Thông tin cũ về Backend Healthy, Frontend localhost và WF03 unpublished là bằng chứng operator-confirmed trước đây, không xác nhận trạng thái hiện tại.
- Docker inventory trước đây bị chặn; operator hiện đã cung cấp evidence runtime mới ghi trong mục 2. Evidence này chưa được kiểm tra lại trực tiếp bằng Docker API trong lượt này.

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

### Cấu hình network đã sửa

`infrastructure/compose.muse-poc-test.yaml` tạo project/network/volumes riêng:

Trước bản sửa này, mọi service chỉ gắn `muse_poc_test` có `internal: true`. Bản hiện tại giữ network đó cho data plane và thêm access bridge riêng cho hai service cần host loopback publication.

- MongoDB test, Backend test và media volume test; không có port publish cho MongoDB hoặc Backend.
- n8n test dùng SQLite volume riêng, UI chỉ bind loopback port 15679, profile `workflow`.
- Gateway chỉ bind loopback port 13002, profile `external`; chỉ service này được Quick Tunnel trỏ tới.
- `muse_poc_test` giữ `internal: true`; chỉ MongoDB và Backend gắn network này.
- `muse_poc_access` là bridge không internal; chỉ Gateway và n8n test gắn network này cùng với network nội bộ.
- Gateway và n8n giữ host bindings loopback `127.0.0.1:13002:13001` và `127.0.0.1:15679:5678`; host port vẫn cấu hình được qua biến env. Backend/MongoDB không publish port.
- Không dùng volumes production và không sửa `infrastructure/compose.yaml` production.

Source gateway xác nhận listener bind `0.0.0.0` trong container, không chỉ container localhost. Network access mới là giả thuyết khắc phục runtime host port; chưa có runtime evidence sau recreate.

```mermaid
flowchart LR
  Host[Host loopback 127.0.0.1:13002] --> G[Muse Gateway]
  G --- I[(muse_poc_test internal)]
  G --- A[(muse_poc_access bridge)]
  N[n8n test] --- I
  N --- A
  I --- B[Backend test]
  I --- DB[(MongoDB test)]
```

Chỉ Gateway và n8n dùng chung access bridge. Backend/MongoDB không gắn bridge này; không publish host port. Host mapping tiếp tục chỉ loopback.

Lệnh operator áp dụng sau khi duyệt runtime fix chỉ nhắm Gateway, không tự start dependency:

```bash
sudo docker compose --project-name sma-muse-poc-test --profile external --env-file infrastructure/.env.muse-poc-test -f infrastructure/compose.muse-poc-test.yaml up -d --no-deps --force-recreate muse-gateway
```

Không thêm profile `workflow`; lệnh không recreate Backend/MongoDB và không bật n8n.

Đã tạo local secret files cho test environment bằng `scripts/prepare_muse_poc_test_env.sh`. Files đều mode 0600, bị gitignore; token agent 256-bit nằm trong file riêng và Backend chỉ nhận hash. Hash đối chiếu đúng, giá trị không được in. Các container chưa chạy. Không commit hai file secret.

Compose resolved-config validation **PASS** trong bộ nhớ: Mongo/Backend chỉ internal network, n8n/Gateway dual-homed, access network bridge, host ports loopback, volumes thuộc project test, Backend env chỉ có token hash. Đây không phải runtime PASS.

### Operator-confirmed incident và trạng thái runtime

- Operator xác nhận Backend image build, isolated MongoDB/media volumes/network được tạo; MongoDB và Backend hiện Healthy. Những state này là operator-reported, chưa được đọc lại trong Docker API ở lượt sửa source.
- MongoDB từng exit code 48 với `Address already in use`; initialization sau đó hoàn tất và một lần manual restart khiến MongoDB cùng Backend khỏe mạnh. **Root cause chưa xác định**; không kết luận do network fix.
- Gateway được báo exit code 0/restart count 0, logs rỗng; Docker inspect cho thấy configured host binding `127.0.0.1:13002` nhưng runtime binding `null`. Request host tới `http://127.0.0.1:13002/` bị connection refused.
- Operator nghi `muse_poc_test` internal-only có thể ngăn port publication hoạt động. Đây là **hypothesis**, cần recreate riêng gateway và kiểm tra runtime binding/HTTP sau đó.
- Gateway source listener đang bind wildcard `0.0.0.0` bên trong container. Static test xác nhận; runtime socket chưa xác minh lại.

## 3. Muse credentials và outbound connectivity

Operator báo cáo các capability dưới đây; đây là **Muse-reported**, chưa có request thực tế xác nhận:

| Capability | Nguồn/kết quả |
|---|---|
| Personal custom HTTP connector | Muse-reported; NOT VERIFIED |
| Secure Bearer credential storage | Muse-reported; NOT VERIFIED end-to-end |
| Authenticated POST JSON | Muse-reported; NOT VERIFIED end-to-end |
| Multipart upload | UNVERIFIED |
| Reuse credential in unattended cron | UNVERIFIED |
| Hostname allowlist theo registered hostname | Muse-reported; cần đăng ký hostname trước khi tạo connector |

Tài liệu công khai hiện hành của Meta mô tả **Muse Connector Platform** với quy trình submit/review; không xác nhận các capability riêng trong tài khoản operator. Xem [Muse Connector Guidelines](https://platform.muse.ai/docs). Vì vậy:

- Bearer secure field và POST JSON được operator báo cáo nhưng chưa có integration evidence. Multipart và unattended cron vẫn **BLOCKED/UNKNOWN**.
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
- Isolated Compose resolved config sau two-network fix: PASS tĩnh; chưa khởi chạy hoặc recreate.
- Cloudflared availability: NOT INSTALLED.
- Docker incident/binding status: operator-confirmed; root cause chưa được xác minh. Runtime sau network fix NOT RUN.
- Muse custom connector/Bearer/POST JSON: Muse-reported, chưa độc lập verify; multipart/cron/quota UNKNOWN.
- WF05/runtime tests, B1–B5 Muse: NOT RUN.
- Real publishing: NOT RUN by design.

**Cổng hiện tại:** operator có thể recreate riêng `muse-gateway` bằng lệnh ở câu trả lời; không dùng `--profile workflow`, nên n8n không khởi chạy. Sau đó cần trả runtime binding, container state và GET `/` result. Đây không bật tunnel hay gửi Muse request.
