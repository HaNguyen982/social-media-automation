# Kiến trúc Social Media Content Automation

## Kiến trúc được audit ở Phase 00

Sơ đồ biểu diễn working tree và workflow export. Đường Frontend → Backend → MongoDB đã được kiểm tra qua API GET. Các đường n8n nghiệp vụ dựa trên định nghĩa tĩnh. Chi tiết bằng chứng nằm ở [PROGRESS.md](PROGRESS.md) và [audit](docs/PHASE_00_AUDIT.md).

```mermaid
flowchart LR
    Browser["Trình duyệt quản trị"] --> Next["Next.js: trang, proxy, auth"]
    Browser -. "form review riêng" .-> WF02["n8n WF02: approve/reject"]
    Next -->|"SSR / REST proxy"| API["NestJS Contents, PublishingLogs, Health"]
    Next -->|"trigger qua webhook xác thực"| WF01["n8n WF01: tạo bài và AI review"]
    Next -->|"trigger theo contentId"| WF03["n8n WF03 Dynamic: điều phối publish"]
    WF01 -->|"hai lượt HTTP"| Ollama["Ollama qwen2.5:3b"]
    WF01 -->|"POST contents"| API
    WF02 -->|"GET content, PATCH review"| API
    WF03 -->|"GET, claim, callback, log"| API
    API -->|"Mongoose"| DB[("MongoDB: nội dung và log")]
    WF03 -->|"REAL: GraphQL createPost"| Buffer["Buffer"]
    Buffer --> Page["Facebook Fanpage"]
    WF03 -->|"SIMULATION"| Stub["Kết quả giả lập nội bộ"]
```

### Triển khai laptop

```mermaid
flowchart TB
    Browser["Trình duyệt trên host"] -->|"127.0.0.1:13000"| FE
    Browser -->|"127.0.0.1:15678"| N8N
    subgraph Host["Ubuntu"]
        Ollama["Ollama ngoài Compose: 172.17.0.1:11434"]
        subgraph Compose["Compose social-media-automation-laptop"]
            subgraph App["Mạng app"]
                FE["frontend:3000"]
                BE["backend:3000"]
                N8N["n8n:5678"]
            end
            subgraph Data["Mạng data internal"]
                Mongo["mongodb:27017"]
                MV[("mongodb_data")]
            end
            NV[("n8n_data")]
            FE --> BE
            FE --> N8N
            N8N --> BE
            BE --> Mongo
            Mongo --> MV
            N8N --> NV
        end
        N8N -->|"host.docker.internal qua host-gateway"| Ollama
    end
```

Backend tham gia cả hai mạng. Compose khai báo healthcheck cho Backend và MongoDB, các port Backend/MongoDB giữ trong mạng Docker. n8n có timezone Asia/Ho_Chi_Minh, dữ liệu bền và biến encryption key. Export còn host-gateway/localhost hoặc cấu hình cần remap cho một số target Backend. Đường n8n → Backend trên sơ đồ thể hiện topology đích của Compose. Runtime URL đã đổi là thông tin bàn giao cần kiểm tra. [Compose](infrastructure/compose.yaml#L16), [WF01 save](n8n_workflow/WF01-CreateAutomatic.json#L212), [WF02 GET](n8n_workflow/WF02-Human-Review.json#L39), [WF03 prepare](n8n_workflow/WF03-Dynamic-Fanpage-Publishing.json#L149).

### Giao tiếp và ranh giới xác thực

| Đường | Cách hoạt động và giới hạn |
| --- | --- |
| Browser → Frontend | Middleware bảo vệ trang quản trị, login cấp cookie HttpOnly ký HMAC, auth API nhận cookie hoặc header quản trị. Kiểm tra Origin/Referer cho ghi qua cookie. GET proxy có kiểm tra endpoint nhạy cảm nhưng không gọi admin auth chung. [Middleware](frontend/src/middleware.ts#L18), [Admin auth](frontend/src/lib/admin-auth.ts#L202), [API proxy](frontend/src/app/api/backend/[[...path]]/route.ts#L34). |
| Frontend → Backend | Browser dùng route cùng origin `/api/backend/*`. SSR chọn URL nội bộ. Proxy gửi key phía server cho request ghi đã xác thực và chặn endpoint tự động nhạy cảm. [API client](frontend/src/lib/api-client.ts#L17), [Server API client](frontend/src/lib/server-api-client.ts#L11), [write proxy](frontend/src/app/api/backend/[[...path]]/route.ts#L78). |
| Frontend → n8n | WF01 và WF03 qua Next route server-side, xác thực/CSRF, input validation, URL/secret từ cấu hình server, timeout. WF03 gửi contentId, trả đã tiếp nhận, UI theo dõi qua contents. WF02 dùng n8n form riêng. [WF01 route](frontend/src/app/api/workflows/wf01/trigger/route.ts), [WF03 route](frontend/src/app/api/workflows/wf03/publish/route.ts#L147), [WF02 form](n8n_workflow/WF02-Human-Review.json#L24). |
| n8n → Backend | API key nội bộ cho ghi contents và callback, GET contents hiện không có guard. POST publishing-logs chưa có guard. Thông tin reviewer là chuỗi tùy chọn trong DTO. Export WF02 chưa khai báo auth ở form trigger. [Controller](backend/src/contents/contents.controller.ts#L26), [Guard](backend/src/auth/internal-api-key.guard.ts#L16), [Review DTO](backend/src/contents/dto/create-content.dto.ts#L76), [Log POST](backend/src/publishing-logs/publishing-logs.controller.ts#L17). |
| Backend → MongoDB | Mongoose dùng URI từ cấu hình. Contents lưu bài, nguồn, review và metadata publish; PublishingLogs lưu event theo content, trạng thái, mode, timestamp. n8n đi qua API, node “Save Content to MongoDB” là HTTP POST vào Backend. [AppModule](backend/src/app.module.ts#L17), [Content schema](backend/src/contents/schemas/content.schema.ts#L48), [Log schema](backend/src/publishing-logs/schemas/publishing-log.schema.ts#L7). |
| n8n → Ollama / Buffer | WF01 gọi Ollama để sinh bài và review. WF03 REAL dùng Buffer GraphQL, `createPost/shareNow`, payload text với assets rỗng. SIMULATION chạy nhánh nội bộ và ghi log, bỏ qua atomic claim hiện tại. [WF01 review](n8n_workflow/WF01-CreateAutomatic.json#L131), [WF03 mode](n8n_workflow/WF03-Dynamic-Fanpage-Publishing.json#L253), [publish](n8n_workflow/WF03-Dynamic-Fanpage-Publishing.json#L290). |

### Vòng đời nội dung và xuất bản

```mermaid
stateDiagram-v2
    [*] --> PENDING_REVIEW: WF01 lưu bài và kết quả AI
    PENDING_REVIEW --> APPROVED: Duyệt biên tập
    PENDING_REVIEW --> REJECTED: Từ chối
    APPROVED --> PUBLISHING_PENDING: REAL và Backend claim nguyên tử
    PUBLISHING_PENDING --> PUBLISHED_CONFIRMED: Callback hợp lệ
    PUBLISHING_PENDING --> PUBLISHING_MANUAL: Outcome mơ hồ được đánh dấu
    PUBLISHING_PENDING --> PUBLISHING_PENDING: Một số nhánh callback lỗi còn hở
```

`PUBLISHING_PENDING`, `PUBLISHING_MANUAL` và `PUBLISHED_CONFIRMED` biểu diễn cặp content status và reconciliation status. WF01 xử lý nội dung không hợp lệ qua nhánh riêng. Duyệt biên tập lưu người/giờ và giữ `medicalReview`. Với REAL, Backend chỉ claim bài APPROVED, HUMAN_APPROVED, cờ human review false, AI medical APPROVED, ID Facebook rỗng, ngày đăng null. WF03 nhận webhook trước khi chạy tiếp, kiểm tra Buffer trả `sent`, có Buffer ID, sentAt và link Facebook đúng mẫu ID. Callback Backend chuyển trạng thái/ghi ID, URL và thời điểm server. Lỗi Buffer đi sang nhánh đánh dấu đối soát. Nếu callback lỗi, graph GET lại trạng thái nhưng node kiểm tra cuối thiếu nhánh xử lý. Backend chỉ finalize/đánh dấu trong reconciliation PENDING. Trạng thái NEEDS_MANUAL_REVIEW còn cần quy trình đối soát chủ động, không tự đưa bài về hàng đợi. [Approve](backend/src/contents/contents.service.ts#L75), [claim](backend/src/contents/contents.service.ts#L119), [callbacks](backend/src/contents/contents.service.ts#L160), [WF03 success mapping](n8n_workflow/WF03-Dynamic-Fanpage-Publishing.json#L348), [WF03 verify](n8n_workflow/WF03-Dynamic-Fanpage-Publishing.json#L438).

## Thay đổi source trong Phase 03

```mermaid
flowchart LR
    Admin["Quản trị viên"] -->|"Duyệt biên tập"| API["Contents API"]
    Reviewer["Reviewer được chỉ định"] -->|"Phiên admin + credential riêng qua Next"| API
    API -->|"Lưu xác minh gắn fingerprint"| DB[("MongoDB")]
    API -->|"Eligibility và lý do"| UI["Posts Manager"]
    UI -->|"ID và fingerprint"| WF03["n8n WF03"]
    WF03 -->|"Đọc eligibility và claim LIVE"| API
    WF03 -->|"SIMULATION"| Logs["PublishingLogs có internal auth"]
    WF03 -->|"LIVE từ claim"| Provider["Buffer"]
    WF03 -->|"Callback theo attempt ID"| API
```

Backend là nguồn quyết định. Cả kết quả AI APPROVED và NEEDS_REVIEW đều cần quyết định y khoa đạt của reviewer được cấp quyền cho đúng phiên bản. AI REJECTED hoặc đánh giá bị thiếu vẫn chặn. Credential reviewer được Backend ánh xạ sang một ID do người vận hành chỉ định. Auth của WF02 form chỉ phục vụ biên tập. API đọc công khai hiện hữu chỉ trả tóm tắt xác minh, giữ chi tiết audit trong MongoDB.

Backend so khớp snapshot hiện tại khi claim và trả lại chính nội dung sẽ gửi cùng attempt ID. WF03 SIMULATION chỉ ghi log. Nhánh LIVE gửi từ dữ liệu claim, rồi chốt trạng thái hoặc giữ khóa để đối soát. Callback lỗi được đọc lại theo ID của bài và kết quả provider. Mọi thay đổi ở đây đã áp dụng trong repository. Các bước cập nhật instance thật cần phê duyệt riêng. [Báo cáo Phase 03](docs/PHASE_03_REPORT.md)

## Kiến trúc MVP trong source sau Phase 08

```mermaid
flowchart LR
    UI["Dashboard quản trị"] --> API["NestJS: eligibility, CRUD, jobs, media"]
    Reviewer["Người xác minh y khoa được ủy quyền"] --> API
    Cron["WF04 n8n Schedule Trigger"] --> API
    API --> WF01["WF01: sinh bài từ context có nguồn"]
    WF01 --> API
    UI --> WF02["WF02: Form duyệt biên tập"]
    WF02 --> API
    UI --> WF03["WF03: xuất bản động"]
    WF03 --> API
    API --> DB[("MongoDB: content, knowledge, job, media, log")]
    API --> Render["TTS + FFmpeg, một render đồng thời"]
    Render --> Disk[("Volume media")]
    WF03 -. "Export LIVE riêng, sau phê duyệt" .-> Provider["Buffer"]
```

- WF04 gọi tick Backend. Tick reserve mỗi job một lần, gọi webhook WF01 cho lịch tạo và ghi log SIMULATION cho lịch xuất bản sau khi đối chiếu revision/eligibility. Bài do lịch tạo vẫn chờ duyệt. Kết quả thực thi không rõ giữ job để đối soát.
- WF02 cập nhật duyệt biên tập. Backend giữ chính sách xác minh y khoa và claim thật gắn với revision/attempt. Candidate WF03 triển khai theo runbook chỉ dẫn đến đọc bài và ghi log mô phỏng.
- Knowledge lưu URL đã đối chiếu và revision. WF01 nhận context từ Backend đã xác thực và lưu provenance. Video có reviewer và revision riêng, script Ollama hoặc trích đoạn có nhãn, TTS tiếng Việt, FFmpeg và volume bền. Đường preview cần phiên quản trị. Mô phỏng video kiểm lại bài nguồn và chỉ ghi nhật ký. Luồng Buffer video giữ claim nội dung sau khi xác nhận eligibility; upload Tus/GraphQL chỉ xem là thành công khi nhận post `sent` kèm ID, thời gian và Facebook URL. Outcome mơ hồ đi vào `NEEDS_MANUAL_REVIEW`, không retry tự động. Test provider chạy trên loopback stub; chưa xác minh tài khoản Buffer hoặc runtime.

```mermaid
flowchart LR
    WAN["Trình duyệt qua DNS/HTTPS"] --> Proxy["Reverse proxy TLS"]
    Proxy --> Front["Next.js"]
    Ops["Quản trị qua mạng riêng"] --> N8N["n8n editor"]
    Front --> N8N
    Front --> Back["NestJS"]
    N8N --> Back
    N8N --> LLM["Ollama host, giới hạn mạng"]
    Back --> Mongo[("MongoDB internal")]
    Back --> Media[("Media volume")]
    Mongo --> Backup["Backup có kiểm tra restore"]
    Media --> Backup
    N8N --> Backup
```

Compose nền giữ topology laptop. VPS dùng overlay Caddy và n8n quản trị qua SSH tunnel. Phase 08 xác minh cấu hình cục bộ. Mốc n8n runtime và việc triển khai thực tế được cập nhật tại [PROGRESS.md](PROGRESS.md). Các lệnh có phê duyệt nằm trong [runbook triển khai](docs/PHASE_08_DEPLOYMENT.md).
