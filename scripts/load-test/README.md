# PickleSlot `k6` Load & Concurrency Proof Suite

Bộ 3 kịch bản `k6` dùng để kiểm chứng trực tiếp các bất biến chịu tải (concurrency invariants) trên hệ thống PickleSlot đang chạy thực tế (PostgreSQL 16 + Redis 7 + NestJS API):

| Script | Kịch bản | Mục tiêu kiểm chứng | Hard Thresholds |
| --- | --- | --- | --- |
| `booking-race.js` | **100 VUs** đặt đồng thời **cùng 1 `(courtId, startTime, endTime)`** | Layer 1 Redis Lua Lock + Layer 2 PostgreSQL `btree_gist` Exclusion Constraint | `created_201 == 1`, `conflict_409 == 99`, `http_5xx == 0`, `checks == 100%` |
| `voucher-oversell.js` | **100 VUs** đặt **100 slot khác nhau** cùng áp 1 mã voucher (`maxUses = 10`) | PostgreSQL `SELECT ... FOR UPDATE` trên bảng `promotions` chống oversell | `created_201 == 10`, `conflict_409 == 90`, `http_5xx == 0`, `checks == 100%`, `usedCount == 10` |
| `webhook-idempotency.js` | **10 VUs** bắn song song **cùng 1 HMAC-signed webhook `eventId`** | Raw-body HMAC-SHA256 + `webhook_events.provider_event_id UNIQUE` | `ok_200 == 10`, `processed_once == 1`, `idempotent_replays == 9`, `http_5xx == 0`, `checks == 100%` |

## Chuẩn bị trước khi chạy

1. Khởi động hạ tầng và seed dữ liệu:
   ```bash
   docker compose up -d
   npm run prisma:migrate -w @pickleslot/api
   npm run prisma:seed -w @pickleslot/api
   ```
2. Build `@pickleslot/shared` và `@pickleslot/api`, sau đó khởi động API (đặt `THROTTLE_LIMIT=1000` khi chạy load test từ cùng 1 IP localhost để không bị per-IP rate limiter mặc định `120 req/phút` chặn):
   ```bash
   npm run build -w @pickleslot/shared
   npm run build -w @pickleslot/api

   # Linux / macOS
   THROTTLE_LIMIT=1000 npm run start -w @pickleslot/api

   # Windows PowerShell
   $env:THROTTLE_LIMIT="1000"; npm run start -w @pickleslot/api
   ```

## Cách 1: Chạy bằng `k6` cài đặt trực tiếp trên máy

```bash
k6 run -e API_BASE_URL=http://localhost:4000/api scripts/load-test/booking-race.js
k6 run -e API_BASE_URL=http://localhost:4000/api scripts/load-test/voucher-oversell.js
k6 run -e API_BASE_URL=http://localhost:4000/api -e WEBHOOK_SECRET=change-me-webhook-hmac-secret scripts/load-test/webhook-idempotency.js
```

## Cách 2: Chạy bằng Docker (`grafana/k6` — không cần cài `k6`)

### Linux / macOS (bash / zsh)
```bash
docker run --rm -i --add-host=host.docker.internal:host-gateway \
  -e API_BASE_URL=http://host.docker.internal:4000/api \
  grafana/k6 run - < scripts/load-test/booking-race.js

docker run --rm -i --add-host=host.docker.internal:host-gateway \
  -e API_BASE_URL=http://host.docker.internal:4000/api \
  grafana/k6 run - < scripts/load-test/voucher-oversell.js

docker run --rm -i --add-host=host.docker.internal:host-gateway \
  -e API_BASE_URL=http://host.docker.internal:4000/api \
  -e WEBHOOK_SECRET=change-me-webhook-hmac-secret \
  grafana/k6 run - < scripts/load-test/webhook-idempotency.js
```

### Windows PowerShell
```powershell
Get-Content -Raw scripts/load-test/booking-race.js | docker run --rm -i --add-host=host.docker.internal:host-gateway -e API_BASE_URL=http://host.docker.internal:4000/api grafana/k6 run -

Get-Content -Raw scripts/load-test/voucher-oversell.js | docker run --rm -i --add-host=host.docker.internal:host-gateway -e API_BASE_URL=http://host.docker.internal:4000/api grafana/k6 run -

Get-Content -Raw scripts/load-test/webhook-idempotency.js | docker run --rm -i --add-host=host.docker.internal:host-gateway -e API_BASE_URL=http://host.docker.internal:4000/api -e WEBHOOK_SECRET=change-me-webhook-hmac-secret grafana/k6 run -
```

## Biến môi trường tùy chọn

| Biến | Mặc định | Mô tả |
| --- | --- | --- |
| `API_BASE_URL` | `http://localhost:4000/api` | Base URL của NestJS API |
| `WEBHOOK_SECRET` | `change-me-webhook-hmac-secret` | Khóa bí mật khớp với `WEBHOOK_SECRET` trong `.env` |
| `PLAYER_EMAIL` / `PLAYER_PASSWORD` | `player1@pickleslot.vn` / `Password123!` | Tài khoản khách hàng dùng trong test |
| `ADMIN_EMAIL` / `ADMIN_PASSWORD` | `admin@pickleslot.vn` / `Password123!` | Tài khoản admin dùng trong `setup()` / `teardown()` |
