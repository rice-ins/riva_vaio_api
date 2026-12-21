#!/bin/sh
# Sao lưu MongoDB và thư mục upload của bản chạy bằng docker-compose.prod.yml.
# Chạy trên VPS, trong thư mục dự án hoặc bất kỳ đâu:
#   sh deploy/backup.sh
# Cron hằng ngày lúc 2h sáng (crontab -e):
#   0 2 * * * sh /opt/vaio-api/deploy/backup.sh >> /var/log/vaio-backup.log 2>&1
set -eu

cd "$(dirname "$0")/.."
BACKUP_DIR=${BACKUP_DIR:-/var/backups/vaio}
KEEP_DAYS=${KEEP_DAYS:-14}
STAMP=$(date +%Y%m%d-%H%M%S)
COMPOSE="docker compose -f docker-compose.prod.yml"

mkdir -p "$BACKUP_DIR"

$COMPOSE exec -T mongo sh -c 'mongodump --quiet --archive --gzip \
  -u "$MONGO_INITDB_ROOT_USERNAME" -p "$MONGO_INITDB_ROOT_PASSWORD" \
  --authenticationDatabase admin --db vaio' \
  > "$BACKUP_DIR/mongo-$STAMP.archive.gz"

# Chứng chỉ / sổ tay lưu trên đĩa (STORAGE_DRIVER=local). Với Cloudinary thư
# mục này gần như trống, file sao lưu rất nhỏ.
$COMPOSE exec -T api tar czf - -C /app/uploads . \
  > "$BACKUP_DIR/uploads-$STAMP.tar.gz"

find "$BACKUP_DIR" -type f \( -name 'mongo-*.archive.gz' -o -name 'uploads-*.tar.gz' \) \
  -mtime +"$KEEP_DAYS" -delete

echo "[$(date '+%F %T')] Đã sao lưu vào $BACKUP_DIR (mongo-$STAMP, uploads-$STAMP)"
