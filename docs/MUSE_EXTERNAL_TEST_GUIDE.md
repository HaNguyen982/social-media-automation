# Hướng dẫn kiểm thử Muse Cloud bên ngoài (chưa kích hoạt)

## Điều kiện tiên quyết

Operator báo cáo personal custom HTTP connector, secure Bearer storage và authenticated POST JSON. Đây là Muse-reported, chưa verify bằng request thật. Multipart và unattended cron credential reuse vẫn unverified. Chỉ tiến hành khi có approval, gateway runtime khỏe, hostname được Muse đăng ký, và cơ chế auth/upload đã được kiểm chứng. Không dùng dữ liệu sức khỏe thật. Không bật publishing.

### HTTPS tunnel miễn phí, tạm thời

Cloudflare Quick Tunnels tạo hostname `trycloudflare.com` tạm mà không cần account/domain theo hướng dẫn chính thức; hostname đổi khi chạy lại và không có uptime/SLA. Quick Tunnel URL có thể truy cập bởi người biết URL nên token Bearer bắt buộc. Chỉ forward tới gateway allowlist PoC, tuyệt đối không forward trực tiếp Backend, Frontend, n8n, MongoDB hay Docker socket.

Sau khi isolated Compose project `sma-muse-poc-test` đã được operator khởi chạy và gateway profile kiểm tra bind `127.0.0.1:13002`, đăng ký hostname hiện hành trong Muse nếu bị giới hạn theo registered hostname. Quick Tunnel hostname thay đổi sau mỗi lần khởi chạy, nên có thể cần cập nhật connector hostname. Chỉ sau đó mới chạy trên host:

```bash
cloudflared tunnel --url http://127.0.0.1:13002
```

Sao chép URL HTTPS do tiến trình hiển thị vào cấu hình agent qua secret/config UI; không dán token vào chat hoặc shell history. Dừng ngay bằng `Ctrl-C`; sau đó dừng riêng gateway theo runbook trong `MUSE_INTEGRATION_POC.md`. Không cài cloudflared, mở firewall hay chạy tunnel trong Phase A.

Quick Tunnel email OTP không phù hợp cho scheduled agent HTTP polling vì challenge cần tương tác trình duyệt. Giữ bảo vệ ở application Bearer token và route allowlist. Xem [Cloudflare Quick Tunnels](https://developers.cloudflare.com/tunnel/get-started/quick-tunnels/) và [thông báo bảo vệ Quick Tunnels bằng email](https://developers.cloudflare.com/changelog/post/2026-10-02-protected-quick-tunnels/).

## Trình tự thử thủ công

1. Operator kiểm tra health trong isolated Backend, feature flag, token hash, media capacity và gateway route; không gửi credential qua URL.
2. Trong n8n test instance (port loopback 15679), tạo credential HTTP Header Auth riêng dùng internal test API key, import `WF05-Muse-Content-Generation-POC.json`, rồi map credential cho Create/Check. Export không chứa credential ID/value. Giữ WF05 inactive; chỉ operator chạy manual workflow trên synthetic topic sau khi chấp thuận.
3. Tạo Muse scheduled agent/task trỏ tới HTTPS URL `/api/muse/jobs/claim`, method POST, header Bearer từ credential store, body `{"type":"ARTICLE"}`. Agent cần poll với backoff, không giữ claim rồi tự claim lại.
4. Khi job nhận được, agent giữ `jobId` + `claimId`; tạo kết quả bằng `POST /api/muse/jobs/{jobId}/result` JSON theo API contract. Thử `ARTICLE_WITH_IMAGE`/`VIDEO` riêng bằng file synthetic hợp lệ và endpoint upload.
5. Chạy lại workflow kiểm tra trạng thái; xác minh COMPLETED/FAILED, media metadata và tải file bằng API nội bộ. Đối chiếu không có Content mới, publishing log, post hoặc call Facebook/Buffer.
6. Thử một ca invalid token, một file sai loại và một job không hoàn tất. Không force reclaim; ghi incident và dừng.

## Prompt sẵn dùng cho agent

> Poll endpoint claim chỉ bằng POST và Bearer credential được cấp. Chỉ xử lý một job đang được claim; giữ jobId và claimId chính xác. Làm theo prompt/context của job, không tự bổ sung dữ kiện y tế hoặc bịa nguồn. Với ARTICLE, gửi JSON `{ "title": "...", "body": "..." }` tới route result. Với ARTICLE_WITH_IMAGE hoặc VIDEO, tải file đúng loại và giới hạn qua multipart route upload; JSON metadata nằm trong field `result`. Nếu không thể hoàn tất, gửi route fail với mã lỗi tổng quát, không gửi token, header, stack trace hoặc nội dung secret. Không retry kết quả đã nhận 2xx/không rõ trạng thái; yêu cầu operator đối soát. Không tạo, duyệt hoặc xuất bản Facebook/Buffer content.

Prompt chỉ là hướng dẫn; cần xác minh khả năng agent gửi multipart, polling/scheduling và xử lý outcome bằng thử nghiệm thật.

## Điểm dừng và bằng chứng

Ghi thời điểm, loại job, status HTTP, jobId đã được rút gọn/mask, hash file synthetic và trạng thái; không ghi Bearer token, URL tunnel sau khi đóng, nội dung y tế hay log raw. Nếu Muse không hỗ trợ auth header an toàn, HTTPS outbound, multipart hoặc scheduled execution, đánh dấu khả năng tương ứng BLOCKED; không mở route rộng hơn để lách.
