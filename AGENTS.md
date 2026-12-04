# Hướng dẫn làm việc trong repository

## Phạm vi và nguồn tài liệu

- Duy trì Next.js, NestJS, MongoDB, n8n, Ollama và Docker Compose. Dùng lại module, route, UI và workflow đang phục vụ luồng chính. Tránh refactor ngoài phạm vi và bảo toàn dữ liệu cũ.
- Dùng [REQUIREMENTS.md](REQUIREMENTS.md) cho phạm vi và tiêu chí, [ARCHITECTURE.md](ARCHITECTURE.md) cho kiến trúc, [MASTER_PLAN.md](MASTER_PLAN.md) cho thứ tự và ngân sách, [TEST_PLAN.md](TEST_PLAN.md) cho ca kiểm thử và [PROGRESS.md](PROGRESS.md) cho kết quả thực tế.
- Phase 00 chỉ chỉnh Markdown. Sau Phase 00, chờ phê duyệt rõ ràng trước khi bắt đầu Phase 03. Mỗi phase kết thúc bằng PASS/FAIL hoặc trạng thái chưa chạy/bị chặn cùng bằng chứng.
- Kiểm tra worktree trước và sau thay đổi. Giữ phần việc chưa commit của người dùng. Không commit/push khi chưa được yêu cầu.

## Phát triển tự chủ và checkpoint Git

- Khi người dùng đã ủy quyền phát triển tự chủ, bám theo MASTER_PLAN.md và REQUIREMENTS.md, triển khai và kiểm thử theo phase. Nếu một tích hợp cần quyền hoặc credential, ghi blocker và tiếp tục các việc độc lập.
- Trước push đầu tiên, xác minh remote, nhánh development và divergence thực tế bằng metadata đã lọc. Dùng nhánh phát triển riêng khi chỉ có main dùng chung. Không force-push, viết lại lịch sử hoặc merge tự động vào main.
- Mỗi checkpoint chỉ stage thay đổi liên quan đã kiểm thử. Rà diff staged, tệp bị ignore và dấu hiệu secret. Commit mô tả rõ phạm vi, push nhánh đã xác minh, đối chiếu SHA remote, rồi ghi kết quả và bước tiếp theo vào PROGRESS.md. Giữ commit local khi push bị chặn.
- Giữ các cổng bảo mật hiện có. Runtime PUT cần nhập credential qua terminal và xác nhận đúng đích. Publish/activate, gửi thật và deploy công khai cần phê duyệt riêng.

## Bảo mật và dữ liệu

- Giữ MongoDB, Backend, Ollama và n8n editor trong phạm vi mạng cần thiết. Dùng auth cho thao tác quản trị và service credential cho callback. Dùng Origin/Referer phù hợp khi xác thực bằng cookie.
- Không in secret, nội dung file môi trường, dữ liệu sức khỏe hoặc credential giải mã. Workflow export chỉ chứa cấu hình đã lọc, mapping credential được gắn trong môi trường đích.
- Phase 00 cấm sửa dữ liệu, SQLite, source, Compose, Dockerfile, biến môi trường, cấu hình runtime và workflow. Chỉ thăm dò read-only. Không restart/rebuild, cài dependency, dùng sudo hoặc thực hiện tác vụ phá hủy.
- Ghi chú NestJS Observe trong [backend/AGENTS.md](backend/AGENTS.md) là tài liệu scaffold. AppModule hiện chưa đăng ký Observe. Mọi cài đặt hoặc gửi telemetry ra ngoài cần phạm vi được người dùng chấp thuận.

## Review và xuất bản

- Giữ kết quả AI medical review gốc. Duyệt biên tập và xác minh y khoa là hai quyết định có bằng chứng riêng. Quyền xác minh y khoa phải gắn với danh tính tin cậy do người có thẩm quyền chỉ định.
- Backend là nơi quyết định eligibility và claim nguyên tử. Frontend hiển thị lý do chặn. WF03 gọi claim ngay trước khi gửi provider. Mọi đường đăng theo lịch và xuất bản media tuân thủ cùng điều kiện.
- Mặc định dùng môi trường cô lập, fixture và SIMULATION hoặc provider stub. Cả SIMULATION cũng có thể ghi log. Chỉ kích hoạt hoặc chạy workflow sau khi kiểm tra config, đích đến và phạm vi được duyệt.
- Giữ chống đăng trùng. Webhook được nhận là trạng thái tiếp nhận. Khi kết quả provider chưa rõ, giữ claim và đối soát. Không tự retry lệnh gửi hoặc reset claim trong tình huống mơ hồ.

## Kiểm thử

- Đọc scripts, test bootstrap và biến cấu hình cần thiết trước khi chạy. Unit test dùng mock model/service. Integration dùng MongoDB riêng. Không dùng database, n8n hoặc tài khoản xuất bản đang phục vụ thật.
- Với thay đổi policy, kiểm thử dữ liệu legacy thiếu field, review bị từ chối, đồng thời hai claim, callback lặp và lỗi giữa provider với MongoDB. Với lịch, kiểm thử trùng tick và múi giờ.
- Ghi lệnh, môi trường, bằng chứng đã lọc và kết quả. Không đánh dấu VERIFIED dựa trên mã nguồn hoặc báo cáo miệng.
