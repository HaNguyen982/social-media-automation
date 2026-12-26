# Triển khai và phục hồi MVP

Compose nền giữ bốn service và hai volume MongoDB/n8n hiện có. Backend thêm volume `media_data` và bộ công cụ render trong image. `compose.vps.yaml` thêm Caddy, chỉ công bố Frontend qua HTTPS. Backend/MongoDB không có host port, n8n giữ bind loopback cho quản trị qua SSH. Cấu hình Ollama host phải giới hạn vào mạng cần thiết và kiểm chứng kết nối từ hai container liên quan.

## Chuẩn bị

1. Kiểm tra domain trỏ đúng máy, firewall 80/443, quyền Docker và dung lượng backup. Mốc khởi điểm cho MVP gồm 4 vCPU, 8–16 GB RAM và 40 GB disk. Đo riêng một lượt Ollama và một video trên máy đích. Render MVP chạy một job trên một tiến trình Backend.
2. Với triển khai mới, tạo `infrastructure/.env` mode `0600` từ `.env.example`. Điền `MONGODB_URI` trỏ máy `mongodb`, với credential ứng dụng và namespace đã thỏa thuận. Với máy đang có dữ liệu, giữ file hiện hành và thêm các biến cần thiết qua quy trình quản lý secret. Sao lưu khóa mã hóa n8n cùng version lưu, giữ bản sao khóa riêng khỏi dữ liệu backup. Reviewer ID và SHA-256 chỉ điền khi người có thẩm quyền đã cấp credential thật. Lưu khóa n8n đọc trạng thái có scope đọc workflow khi gói n8n hỗ trợ. Khóa thử, khóa quản trị và khóa kết nối nội bộ phải khác nhau.
3. Thiết lập `MVP_PUBLIC_DOMAIN` với hostname thật, `N8N_WF01_WEBHOOK_URL` và `N8N_WF03_WEBHOOK_URL` theo đường dẫn đã xác nhận. Dùng `MEDIA_OLLAMA_URL=http://host.docker.internal:11434` khi dịch vụ host đã sẵn sàng. `N8N_WF01_KNOWLEDGE_ENABLED` chỉ bật sau khi WF01 tương ứng đã được duyệt đồng bộ. Mặc định không bật lịch mới cho môi trường thật trước khi fixture PASS.

Validation không cần chạy container, không render giá trị secret ra terminal:

```bash
docker compose --env-file /dev/null -f infrastructure/compose.yaml config --no-interpolate --quiet
docker compose --env-file /dev/null -f infrastructure/compose.yaml -f infrastructure/compose.vps.yaml config --no-interpolate --quiet
```

## Triển khai có phê duyệt

Chạy trên VPS mới được phép. Với laptop đang dùng hoặc VPS có dữ liệu, giữ Compose project/volume hiện có và dùng maintenance gate trong runbook Phase 03.1. Xác nhận snapshot, rollback image và WF03 unpublished trước khi thay app. Chỉ thêm hoặc nâng cấp workflow tại cổng phê duyệt riêng.

```bash
docker compose --env-file infrastructure/.env -f infrastructure/compose.yaml -f infrastructure/compose.vps.yaml config --quiet
docker compose --env-file infrastructure/.env -f infrastructure/compose.yaml -f infrastructure/compose.vps.yaml build backend frontend
docker compose --env-file infrastructure/.env -f infrastructure/compose.yaml -f infrastructure/compose.vps.yaml up -d mongodb n8n backend frontend proxy
docker compose --env-file infrastructure/.env -f infrastructure/compose.yaml -f infrastructure/compose.vps.yaml ps
curl --fail --silent --show-error --output /dev/null "https://${MVP_PUBLIC_DOMAIN}/login"
```

Mở quản trị n8n qua `ssh -L 15678:127.0.0.1:15678 <vps>`. Xác nhận Backend readiness có MongoDB, Frontend HTTPS redirect và certificate, API dữ liệu từ chối truy cập ngoài phiên. Đếm dữ liệu trước và sau từ phiên được phép, giữ ID workflow và activation state đã được xác nhận. Sau đó dùng checklist demo có dữ liệu thử. Dùng lịch nội bộ hoặc nhu cầu inbox trước khi mở thêm webhook ra Internet.

## Backup trước khi thay đổi

Chạy tại cửa sổ đã duyệt. Tạo snapshot nhất quán bằng cách ngừng các tác vụ ghi theo quy trình vận hành. Đối chiếu execution đang chạy và giữ khóa bài cần đối soát. Khối ví dụ dưới tạo archive MongoDB và bản tar media. Ghi dữ liệu vào đường dẫn ngoài repository.

```bash
umask 077
backup_dir=$(mktemp -d "$HOME/sma-backup.XXXXXX")
compose=(docker compose --env-file infrastructure/.env -f infrastructure/compose.yaml)
read -r -p 'MongoDB namespace: ' app_db
"${compose[@]}" exec -T mongodb sh -ec 'exec mongodump --username "$MONGO_INITDB_ROOT_USERNAME" --password "$MONGO_INITDB_ROOT_PASSWORD" --authenticationDatabase admin --db "${1:?missing database}" --archive --gzip' _ "$app_db" > "$backup_dir/mongo.archive.gz"
"${compose[@]}" exec -T backend tar -C /app/var/media -czf - . > "$backup_dir/media.tar.gz"
```

Đối chiếu tên database trong cấu hình dự án trước khi dùng lệnh. Với n8n SQLite, chỉ sao chép toàn thư mục `.n8n` sau khi dừng riêng n8n ở maintenance window đã được duyệt. Giữ cả dữ liệu binary và metadata. Lưu credential vault/key riêng, không xuất bản giải mã. Thao tác dừng và `start` dưới đây thay đổi runtime, cần đồng ý riêng.

```bash
mkdir -m 700 "$backup_dir/n8n"
"${compose[@]}" stop n8n
"${compose[@]}" cp n8n:/home/node/.n8n/. "$backup_dir/n8n"
"${compose[@]}" start n8n
python3 - "$backup_dir/n8n/database.sqlite" <<'PY'
import sqlite3, sys
from pathlib import Path
db = sqlite3.connect(Path(sys.argv[1]).resolve().as_uri() + '?mode=ro', uri=True)
assert db.execute('PRAGMA integrity_check').fetchone() == ('ok',)
print('SQLite integrity: OK')
PY
sha256sum "$backup_dir/mongo.archive.gz" "$backup_dir/media.tar.gz" "$backup_dir/n8n/database.sqlite" > "$backup_dir/SHA256SUMS"
```

## Diễn tập restore và rollback

1. Tạo MongoDB và n8n mới biệt lập, không gắn volume hiện dùng. Giới hạn mạng outbound và dùng đích workflow/provider stub. Kiểm SHA-256 rồi chạy `mongorestore --uri "$ISOLATED_MONGO_URI" --gzip --archive="$RESTORE_ARCHIVE" --nsFrom "${app_db:?missing database}.*" --nsTo 'sma_restore.*'`. URI chỉ có hiệu lực cho môi trường restore. So ID, trạng thái publish, review và sample log. Không dùng `--drop`.
2. Restore media vào volume thử, giữ tương ứng metadata/file theo ID. Kiểm file MP4/SRT và range response. Tạo thư mục n8n riêng từ bản sao của backup, chạy cùng phiên bản và giữ key tách biệt. Kiểm integrity, số workflow và khả năng mở credential thử trên mạng cách ly. Không khởi động từ backup có workflow gửi thật nếu chưa khóa egress.
3. Khi rollout app lỗi, quay về image trước cutover với override app-only và `up -d --no-deps --no-build backend frontend`. Cấu hình/cổng và volume gốc giữ theo runbook Phase 03.1. Chỉ dùng restore dữ liệu sau khi sự cố mất dữ liệu đã được xác nhận và có phê duyệt riêng. [Rollback Phase 03.1](PHASE_03_1_DEPLOYMENT.md)

MongoDB archive/restore kiểm thử bằng [MongoDB Database Tools](https://www.mongodb.com/docs/database-tools/). Compose và Caddy có kiểm tra cấu hình cục bộ. Nghiệm thu archive n8n/media thật, HTTPS trên VPS và rollback image runtime tiếp tục phụ thuộc quyền vận hành và hạ tầng đích.
