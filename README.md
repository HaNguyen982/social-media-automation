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

1. WF01 sinh bài nháp và lưu đánh giá AI, có thể dùng tri thức đã đối chiếu nguồn.
2. Biên tập viên dùng Frontend hoặc WF02. Reviewer đủ thẩm quyền xác minh y khoa trên đúng phiên bản.
3. WF03 candidate ghi kết quả mô phỏng khi bài đủ điều kiện. WF04 xử lý job tạo bài và mô phỏng theo lịch.
4. Video được render cục bộ, duyệt riêng trước khi mô phỏng. Nhật ký xuất bản và đối soát đọc từ Backend.

## Trạng thái

Đăng Facebook qua Buffer được báo cáo thành công ở môi trường trước. Trạng thái, phiên bản nhánh và các cổng vận hành hiện tại nằm trong [PROGRESS.md](PROGRESS.md).

- [Hướng dẫn demo và bàn giao MVP](docs/PHASE_09_ACCEPTANCE.md)
- [Chuẩn bị Docker Compose, VPS và phục hồi](docs/PHASE_08_DEPLOYMENT.md)
- [Đồng bộ draft WF03 có kiểm soát](docs/PHASE_03_1_WORKFLOW_SYNC.md)
