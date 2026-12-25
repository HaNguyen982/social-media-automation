# Social Media Automation

Đồ án xây dựng hệ thống tự động tạo, duyệt và đăng bài lên Facebook Fanpage.

## Công nghệ

- Frontend: Next.js
- Backend: NestJS
- Database: MongoDB
- Workflow Automation: n8n
- AI: Ollama
- Social Publishing: Buffer API

## Cấu trúc

- frontend/: Giao diện quản trị
- backend/: REST API và xử lý nội dung
- n8n_workflow/: WF01, WF02, WF03
- infrastructure/: Cấu hình hạ tầng

## Quy trình

1. Trang Generator tạo bài viết kèm một ảnh qua Backend Gemini/FLUX; bài ở trạng thái chờ duyệt và có thể dùng RAG hoặc tri thức đã đối chiếu nguồn. WF01 hiện có vẫn giữ nguyên.
2. Biên tập viên dùng Frontend hoặc WF02. Reviewer đủ thẩm quyền xác minh y khoa trên đúng phiên bản.
3. WF03 candidate ghi kết quả mô phỏng khi bài đủ điều kiện. WF04 xử lý job tạo bài và mô phỏng theo lịch.
4. Video được render cục bộ, duyệt riêng trước khi mô phỏng. Nhật ký xuất bản và đối soát đọc từ Backend.

Generator dùng `POST /api/contents/generate-article` qua proxy Next.js có xác thực quản trị; API key Backend chỉ được gắn ở server. Ảnh xem trước đi qua route xác thực `/api/articles/:id/image`. Giao diện phân biệt đối chiếu nguồn tri thức với xác minh y khoa.

Session 2 MVP article path đã được nghiệm thu có giới hạn: Gemini Standard (`gemini-3.5-flash-lite`) và Cloudflare FLUX.1 Schnell PASS; Gemini Advanced (`gemini-3.8-flash`) BLOCKED sau HTTP 503 trước đó và timeout gần nhất. RAG runtime threshold là `0.75`, với corpus nghiệm thu chỉ có hai mục. Bài được tạo trước lần chỉnh threshold cuối; không có xác nhận end-to-end mới tại `0.75`. Xem [PROGRESS.md](PROGRESS.md) và [TEST_PLAN.md](TEST_PLAN.md) để biết kết quả và giới hạn.

## Trạng thái

Đăng Facebook qua Buffer được báo cáo thành công ở môi trường trước. Trạng thái, phiên bản nhánh và các cổng vận hành hiện tại nằm trong [PROGRESS.md](PROGRESS.md).

- [Hướng dẫn demo và bàn giao MVP](docs/PHASE_09_ACCEPTANCE.md)
- [Chuẩn bị Docker Compose, VPS và phục hồi](docs/PHASE_08_DEPLOYMENT.md)
- [Đồng bộ draft WF03 có kiểm soát](docs/PHASE_03_1_WORKFLOW_SYNC.md)
