# Kho tri thức và nguồn mẫu

## Dữ liệu mẫu đã đối chiếu

Nhập các mục mẫu dưới đây từ `/knowledge` hoặc `POST /api/knowledge` trên môi trường demo. Các mục tạo mới chờ đối chiếu nguồn. Mở liên kết trước khi xác nhận bản đang hiển thị. Đây là bước biên tập của kho tri thức. Quy trình xác minh y khoa của bài viết tiếp tục áp dụng riêng.

| Loại và nhóm | Tiêu đề | Tóm tắt mẫu | Nguồn |
|---|---|---|---|
| `DISEASE` / `WESTERN` | Cúm mùa | Cúm là bệnh đường hô hấp truyền nhiễm do virus cúm gây ra. Mức độ bệnh khác nhau giữa người mắc. | [CDC, About Influenza](https://www.cdc.gov/flu/about/index.html) |
| `REMEDY` / `WESTERN` | Rửa tay với xà phòng | Vệ sinh tay giúp hạn chế sự lây lan của nhiễm trùng đường hô hấp và tiêu hóa. | [CDC, About Handwashing](https://www.cdc.gov/clean-hands/about/index.html) |
| `REMEDY` / `EASTERN` | Thái cực quyền | Thái cực quyền là bài tập kết hợp chuyển động chậm, hô hấp và tập trung. Một số nghiên cứu cho thấy tập luyện có thể hỗ trợ thăng bằng ở người lớn tuổi. | [NIH NCCIH, 6 Tips for Older Adults](https://www.nccih.nih.gov/health/tips/psychological-and-physical-practices-for-older-adults) |

## Tích hợp WF01

- Giữ [export WF01 Phase 03](../n8n_workflow/WF01-CreateAutomatic.json) làm mốc cho runbook đối chiếu. [Export Phase 05](../n8n_workflow/phase05/WF01-CreateAutomatic.json) giữ 14 node, node ID và topology. Delta nhận context, lấy chủ đề từ yêu cầu, bỏ URL do mô hình tạo, giữ lựa chọn nhánh AI và chuyển revision nguồn vào payload lưu bài.
- Trong môi trường cô lập, gắn credential và URL nội bộ, dùng Ollama thật hoặc stub đã gắn nhãn. Chỉ đặt `N8N_WF01_KNOWLEDGE_ENABLED=true` cho Frontend sau khi đồng bộ và xác minh export tương ứng ở môi trường đích.
- Generator gửi tối đa ba ID. Backend lấy bản đã đối chiếu nguồn. Khi WF01 lưu bài, Backend so lại revision và lưu URL từ bản ghi nguồn cùng `knowledgeRefs`. URL từ mô hình không được lấy làm provenance. WF01 tiếp tục lưu bản chờ duyệt biên tập.
- Nghiệm thu runtime yêu cầu tạo fixture từ Generator, đọc lại `sourceUrls`, `knowledgeRefs` và trạng thái review, rồi thử sửa mục tri thức trước callback lưu bài để thấy HTTP 409.
