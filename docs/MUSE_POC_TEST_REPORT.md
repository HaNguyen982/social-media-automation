# Báo cáo kiểm thử Muse PoC

## Phạm vi và môi trường

Kiểm thử bằng HTTP client Supertest, Nest controller thật và `mongod` tạm với dbpath/socket riêng trong `/tmp`; token và internal key là fixture ngẫu nhiên trong process. Không dùng database ứng dụng, n8n runtime, Buffer, Facebook, tài khoản Muse hoặc provider ngoài. Gateway test dùng HTTP server upstream stub cục bộ. Kết quả dưới đây chỉ chứng minh đường mô phỏng.

## Ca kiểm thử

| Ca | Mục tiêu | Bằng chứng mong đợi |
|---|---|---|
| M01 | Request agent thiếu token | 401 |
| M02 | Feature flag tắt | 401 fail-closed |
| M03 | Queue rỗng | `job:null` |
| M04 | Tạo job không internal auth | 401 |
| M05 | Hai claim đồng thời | Tối đa một job được cấp |
| M06 | Sai claim UUID / duplicate result | 400 hoặc 409, không đổi result đã hoàn tất |
| M07 | ARTICLE JSON | COMPLETED, result đọc lại được |
| M08 | PNG hợp lệ | Signature check, file persistent và tải qua internal route |
| M09 | MP4 hợp lệ | `ftyp`, lưu metadata/file |
| M10 | Signature sai | 400, không hoàn tất |
| M11 | Ảnh >12 MiB | 400 |
| M12 | Claim sai khi fail | 409; claim thật ghi FAILED |
| M13 | Gateway route khác/GET | 404 và không tới upstream |
| M14 | Gateway allowlist POST | Bearer/body được forward đến stub |

## Lệnh chạy và kết quả thực tế

```bash
cd backend
PHASE03_TEST_MONGOD=/tmp/social-media-phase03-mongo.Bp50M4/mongod npm test -- --runInBand --config ./test/jest-e2e.json test/muse-poc.e2e-spec.ts
cd ..
node --test scripts/muse-poc-gateway.test.mjs
```

Fixture `mongod` lấy từ môi trường test cô lập đã có trong `/tmp`; mỗi suite tự tạo dbpath mới và dọn sau khi kết thúc. Không chạy app production.

- PoC HTTP integration trên MongoDB fixture: **7/7 PASS**.
- Toàn bộ Backend Jest: **4 suites passed; 27 passed, 4 skipped**. Các skip hiện hữu được giữ nguyên; không coi là PASS.
- Gateway allowlist/stub: **1/1 PASS**.
- Backend build: **PASS**.
- Backend lint: **PASS với cảnh báo**; 3 cảnh báo nằm trong fixture/test hiện hữu, không thuộc module PoC (ghi lại lệnh và trạng thái cuối trong `PROGRESS.md`).
- WF05 JSON, HTTP auth type, graph link, inactive, không mang credential ID runtime và không có provider/publish node: **PASS tĩnh**.
- Compose `config --quiet`: **PASS**, không khởi chạy service.

## Phân biệt bằng chứng

- **Muse giả lập:** Supertest gửi job/result/upload; không chứng minh Muse Cloud tương thích.
- **Provider stub:** gateway upstream HTTP local; không gọi dịch vụ tunnel thật.
- **Runtime Muse/n8n:** NOT RUN.
- **Facebook/Buffer:** NOT RUN; không có publish call trong module PoC.
- **Hiện trạng n8n runtime:** không import, sửa, kích hoạt hoặc chạy workflow.

## Giới hạn

Image fixture là header PNG nhỏ, video fixture là MP4 signature tối thiểu, không phải media giải mã/render được. External acceptance phải dùng asset synthetic hợp lệ và xác minh upload/đọc/cleanup trong test area. Quota parser, rate limiting và malware scanning chưa có; giữ tunnel thử nghiệm trong thời gian ngắn và token riêng.
