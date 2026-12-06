# 🏓 PickleSlot — Multi-Venue Pickleball Court Booking & Concurrency-Safe Platform

> Nền tảng đặt sân Pickleball đa cụm sân (Multi-Venue) với kiến trúc **chống trùng lịch 2 tầng (Two-Layer Concurrency Control)**, **chống oversell voucher**, **HMAC-SHA256 idempotent webhook**, **hủy giữ chỗ tự động 2 tầng** và **lịch sân realtime mobile-first**.

[![NestJS](https://img.shields.io/badge/API-NestJS%2011%20%2B%20Prisma%206-E0234E?logo=nestjs)](apps/api)
[![Next.js](https://img.shields.io/badge/Web-Next.js%2015%20%2B%20Tailwind%20CSS-000000?logo=nextdotjs)](apps/web)
[![PostgreSQL](https://img.shields.io/badge/DB-PostgreSQL%2016%20(btree__gist)-336791?logo=postgresql)](apps/api/prisma)
[![Redis](https://img.shields.io/badge/Cache%20%26%20Queue-Redis%207%20%2B%20BullMQ-DC382D?logo=redis)](docker-compose.yml)
[![Tests](https://img.shields.io/badge/Tests-136%2F136%20Passed%20%7C%20k6%20100%25-16A34A)](#kết-quả-kiểm-thử--benchmark-thực-tế)

---

## ✨ Điểm ăn tiền kỹ thuật (Engineering Highlights)

1. **Two-Layer Concurrency Control — Chống trùng lịch tuyệt đối (`0%` Double-Booking)**
   - **Layer 1 (Fast-Fail Coordination):** Trước khi mở DB transaction, API khóa nguyên tử toàn bộ các bucket 30 phút của khung giờ (`[startTime, endTime)`) bằng **Redis Lua Script** (`NX PX`, trả về `409 SLOT_BEING_HELD` tức thì khi có tranh chấp, giải phóng bằng token-verified Lua script).
   - **Layer 2 (Authoritative Source of Truth):** PostgreSQL cưỡng chế bất biến không chồng lấn ở mức storage bằng `btree_gist` **Exclusion Constraint** (`EXCLUDE USING gist (court_id WITH =, time_range WITH &&) WHERE (status IN ('PENDING_PAYMENT', 'CONFIRMED'))`). Ngay cả khi Redis failover hoặc bị bypass hoàn toàn, PostgreSQL vẫn chặn giao dịch trùng lặp với SQLSTATE `23P01` (`409 SLOT_ALREADY_TAKEN`).
   - Xem phân tích quyết định thiết kế tại [ADR-0001: Hybrid Concurrency Control](docs/adr/0001-hybrid-concurrency-control.md).

2. **Anti-Oversell Flash Sale & Voucher Engine**
   - Hỗ trợ đồng thời **Auto-Campaign** (tự động chọn chiến dịch giảm nhiều nhất) và **Voucher Code** (mã giới hạn số lượt toàn hệ thống `maxUses` và theo người dùng `perUserLimit`).
   - Giữ suất khuyến mãi trong cùng DB transaction bằng `SELECT ... FROM promotions ... FOR UPDATE` kết hợp ràng buộc `CHECK (used_count <= max_uses)` ở tầng PostgreSQL.
   - Theo dõi vòng đời `PromotionRedemption` (`RESERVED` → `CONSUMED` khi thanh toán thành công, hoặc `RELEASED` + hoàn `used_count - 1` khi hủy/hết hạn giữ chỗ). Hỗ trợ xác nhận tức thì (`CONFIRMED`) với đơn `0đ`.

3. **HMAC-SHA256 Idempotent Webhooks & Late-Payment Reconciliation**
   - Xác thực chữ ký từ **raw HTTP body bytes** (`sha256=HMAC-SHA256(secret, "${timestamp}.${rawBody}")`) bằng so sánh hằng thời gian `crypto.timingSafeEqual`, chống replay attack với cửa sổ lệch thời gian `±300s`.
   - **Idempotency gate đầu transaction:** Insert vào `webhook_events` với `UNIQUE(provider_event_id) ON CONFLICT DO NOTHING` — mọi lần gửi trùng hoặc gửi song song đều trả `200 { ok: true, idempotent: true }` mà không làm sai lệch trạng thái đơn hay số dư voucher.
   - **Late-Payment Reconciliation:** Nếu webhook `SUCCEEDED` đến muộn sau khi đơn đã `EXPIRED` (tránh ghi đè lên người đặt sau), hệ thống **không hồi sinh booking** mà chuyển giao dịch sang `LATE_PAYMENT_NEEDS_REFUND` và đưa vào hàng đợi đối soát của Admin (`/admin/reconciliation`).
   - Xem chi tiết tại [ADR-0002: Webhook Idempotency & Late Payment](docs/adr/0002-webhook-idempotency-and-late-payment.md).

4. **Dual Auto-Expiration (Hủy giữ chỗ tự động 2 tầng)**
   - **Tầng 1 (Precision):** Mỗi đơn `PENDING_PAYMENT` lên lịch 1 **BullMQ delayed job** chạy đúng thời điểm `expiresAt` (hủy job ngay khi thanh toán hoặc khách tự hủy).
   - **Tầng 2 (Safety Net):** **Cron Sweeper** chạy định kỳ mỗi phút với khóa phân tán **Redis `SET NX`** (leader election cho multi-instance), quét sạch mọi đơn quá hạn bị lỡ khi queue/worker restart. Cả hai tầng đều dùng `UPDATE ... WHERE status = 'PENDING_PAYMENT' AND expires_at <= NOW() RETURNING ...` để đảm bảo hoàn toàn idempotent.

5. **Realtime Mobile-First Calendar & Multi-Role Experience**
   - **Socket.IO + Redis Pub/Sub Adapter** phát sự kiện `court.slot.updated` theo từng room `venue:{venueId}:date:{YYYY-MM-DD}`, giúp mọi thiết bị đang mở lịch sân cập nhật trạng thái `PENDING_PAYMENT` / `CONFIRMED` / `EXPIRED` / `CANCELLED` gần như tức thời.
   - Giao diện tối ưu mobile (`BottomNav`, `BookingStickyBar`, `CourtGrid` chọn slot bằng 1 chạm, đồng hồ đếm ngược đồng bộ theo clock server) cùng đầy đủ cổng quản trị cho **Owner** (cụm sân, bảng giá theo khung giờ/ngày, khóa sân bảo trì, đơn đặt, khuyến mãi, biểu đồ doanh thu Recharts) và **Admin** (duyệt cụm sân, khuyến mãi toàn sàn, đối soát hoàn tiền trễ, quản lý người dùng).

---

## 🏗️ Kiến trúc hệ thống (System Architecture)

```mermaid
flowchart LR
    subgraph Clients["Clients (Mobile-First & Desktop)"]
        Player["Player Web App<br/>(Next.js 15)"]
        Owner["Owner Portal<br/>(Venues / Pricing / Analytics)"]
        Admin["Admin Console<br/>(Approval / Reconciliation)"]
    end

    subgraph API["NestJS 11 Modular Monolith (:4000)"]
        REST["REST API (/api/*)<br/>JWT + RBAC + Zod + Throttler"]
        WS["Socket.IO Gateway<br/>(room: venue:{venueId}:date:{YYYY-MM-DD})"]
        Engine["BookingEngineService<br/>+ PromotionsService"]
        Webhook["PaymentsWebhookService<br/>(Raw-Body HMAC + Idempotency)"]
        Workers["BullMQ Worker<br/>+ Leader-Locked Cron Sweeper"]
    end

    subgraph Data["Infrastructure (Docker Compose)"]
        Redis[("Redis 7<br/>• Multi-Bucket Lua Locks<br/>• BullMQ Delayed Queue<br/>• Socket.IO Pub/Sub Adapter")]
        PG[("PostgreSQL 16<br/>• btree_gist Exclusion Constraint<br/>• Row Locks (FOR UPDATE)<br/>• CHECK (used_count <= max_uses)<br/>• UNIQUE(provider_event_id)")]
    end

    Player <-->|"HTTPS / REST + WS"| REST
    Player <-->|"court.slot.updated"| WS
    Owner <-->|"REST + Analytics"| REST
    Admin <-->|"REST + Reconciliation"| REST

    REST --> Engine
    REST --> Webhook
    Engine -->|"1. Atomic Lua Lock (5s TTL)"| Redis
    Engine -->|"2. ACID Tx + btree_gist + FOR UPDATE"| PG
    Engine -->|"3. Schedule Delayed Expiry"| Redis
    Engine -->|"4. Broadcast Slot Change"| WS

    Webhook -->|"HMAC Verify + UNIQUE eventId + FOR UPDATE"| PG
    Webhook -->|"Cancel Expiry Job"| Redis
    Webhook -->|"Broadcast CONFIRMED/CANCELLED"| WS

    Workers -->|"Consume Delayed Jobs & NX Leader Lock"| Redis
    Workers -->|"Idempotent EXPIRED + Release Quota"| PG
    Workers -->|"Broadcast EXPIRED"| WS
    WS <-->|"Pub/Sub Sync"| Redis
```

---

## 🔒 Luồng xử lý đặt sân đồng thời (Two-Layer Concurrency Sequence)

```mermaid
sequenceDiagram
    autonumber
    actor P1 as Player 1 (VU #1)
    actor P2 as Player 2 (VU #2..100)
    participant API as NestJS BookingEngine
    participant Redis as Redis 7 (Lua Lock + BullMQ)
    participant PG as PostgreSQL 16 (btree_gist)
    participant WS as Socket.IO Room

    par Concurrent POST /api/bookings (same court & time range)
        P1->>API: POST /api/bookings (18:00-19:00)
        P2->>API: POST /api/bookings (18:00-19:00)
    end

    API->>Redis: EVAL multi-bucket acquire Lua (keys: lock:court:{id}:{bucket})
    Redis-->>API: P1 acquires lock (token A, TTL 5s)
    API->>Redis: EVAL multi-bucket acquire Lua (for P2)
    Redis-->>API: 0 (Contention — Fast-Fail)
    API-->>P2: 409 Conflict (SLOT_BEING_HELD)

    Note over API,PG: Layer 2 — PostgreSQL ACID Transaction (Source of Truth)
    API->>PG: BEGIN TRANSACTION
    API->>PG: Check overlapping court_blocks (tstzrange &&)
    API->>PG: SELECT ... FROM promotions FOR UPDATE (if voucher/campaign)
    API->>PG: INSERT INTO bookings (status = PENDING_PAYMENT)
    Note right of PG: Enforces btree_gist EXCLUDE constraint<br/>(SQLSTATE 23P01 -> 409 SLOT_ALREADY_TAKEN<br/>even if Redis lock is bypassed)
    API->>PG: INSERT promotion_redemptions + payment_transactions
    API->>PG: COMMIT

    API->>Redis: EVAL token-verified release Lua (token A)
    API->>Redis: BullMQ add delayed expiration job (at expiresAt)
    API->>WS: Emit court.slot.updated (room: venue:{venueId}:date:{YYYY-MM-DD}, status: PENDING_PAYMENT)
    WS-->>P2: Realtime UI updates slot to "Đang giữ chỗ"
    API-->>P1: 201 Created (booking + paymentCode + expiresAt)
```

---

## 🧰 Công nghệ & Cấu trúc thư mục

| Thành phần | Công nghệ chính |
| --- | --- |
| **Monorepo** | npm workspaces (`@pickleslot/shared`, `@pickleslot/api`, `@pickleslot/web`) |
| **Backend API** | NestJS 11, TypeScript, Prisma 6, Zod, Argon2, JWT + Refresh Cookie Rotation, Helmet, `@nestjs/throttler` |
| **Database & Concurrency** | PostgreSQL 16 (`btree_gist` exclusion constraint, `tstzrange`, `FOR UPDATE`), Redis 7 (`ioredis` Lua scripts, BullMQ 6) |
| **Realtime** | Socket.IO 4 + `@socket.io/redis-adapter` |
| **Frontend Web** | Next.js 15 (App Router), React 19, Tailwind CSS 3, TanStack Query 5, Recharts, Phosphor Icons |
| **Testing & Load Proof** | Jest (Unit, Integration, E2E + Supertest), `k6` (100-VU race, voucher oversell, webhook idempotency) |

```text
.
├── apps/
│   ├── api/                  # NestJS API, Prisma schema & migrations, integration & E2E tests
│   └── web/                  # Next.js 15 mobile-first web app (Player / Owner / Admin portals)
├── packages/
│   └── shared/               # Shared enums, Zod validation schemas, 30-min time-bucket utilities
├── scripts/
│   └── load-test/            # Bộ 3 kịch bản k6 kiểm chứng concurrency & idempotency
├── docs/
│   ├── adr/                  # Architecture Decision Records (ADR-0001, ADR-0002)
│   └── superpowers/          # Spec & implementation plan
├── GLOSSARY.md               # Domain ubiquitous language
└── docker-compose.yml        # PostgreSQL 16 + Redis 7 local stack
```

---

## 🚀 Khởi chạy nhanh (Quickstart)

### Yêu cầu môi trường
- **Node.js** `>= 20.19` (khuyến nghị Node 22 LTS — yêu cầu `>= 20.19` cho flag `--env-file-if-exists` của lệnh `prisma:migrate`) & **npm** `>= 10`
- **Docker** & **Docker Compose** (để chạy PostgreSQL 16, Redis 7 và `grafana/k6`)

### 1. Khởi động hạ tầng & cài đặt phụ thuộc
```bash
# 1. Tạo file biến môi trường
cp .env.example .env

# 2. Khởi động PostgreSQL 16 + Redis 7
docker compose up -d

# 3. Cài đặt dependencies toàn monorepo (tự động build @pickleslot/shared qua postinstall)
npm install

# 4. Build gói @pickleslot/shared (chạy tường minh trước khi start API/Web hoặc sau khi sửa packages/shared)
npm run build -w @pickleslot/shared
```

### 2. Chạy Prisma Migration & Seed dữ liệu mẫu
```bash
npm run prisma:generate -w @pickleslot/api
npm run prisma:migrate -w @pickleslot/api
npm run prisma:seed -w @pickleslot/api
```

### 3. Chạy đồng thời API (`:4000`) và Web (`:3000`)
Mở 2 terminal riêng biệt:

```bash
# Terminal 1 — NestJS API (http://localhost:4000/api/health)
npm run start:dev -w @pickleslot/api

# Terminal 2 — Next.js Web UI (http://localhost:3000)
npm run dev -w @pickleslot/web
```

---

## 👤 Tài khoản & Khuyến mãi Demo (Pre-seeded)

Mật khẩu mặc định cho tất cả tài khoản demo: **`Password123!`**

| Vai trò | Email | Quyền & Dữ liệu gắn sẵn |
| --- | --- | --- |
| **ADMIN** | `admin@pickleslot.vn` | Duyệt cụm sân, tạo khuyến mãi toàn sàn, đối soát `LATE_PAYMENT_NEEDS_REFUND`, quản lý user |
| **OWNER** | `owner1@pickleslot.vn` | Sở hữu **Thảo Điền Pickleball Club** (4 sân, TP.HCM) & **Quận 7 Pickleball Arena** (4 sân, TP.HCM) |
| **OWNER** | `owner2@pickleslot.vn` | Sở hữu **Cầu Giấy Smash Club** (4 sân, Hà Nội) |
| **CUSTOMER** | `player1@pickleslot.vn` | Đặt sân, áp mã voucher, thanh toán Mock VietQR, xem/hủy đơn tại `/my-bookings` |
| **CUSTOMER** | `player2@pickleslot.vn` | Dùng để mở tab thứ 2 test tranh chấp đặt cùng khung giờ realtime |

**Khuyến mãi đã seed sẵn:**
- **Auto-Campaign:** `Khai trương mùa giải -15%` (tự động giảm 15%, tối đa `40.000đ`, áp dụng toàn sàn).
- **Voucher Code:** `PICKLE50` (nhập mã để giảm 20%, tối đa `50.000đ`, giới hạn `maxUses = 10`, `perUserLimit = 1`).

---

## 🎤 Kịch bản Demo Bảo vệ Đồ án (Capstone Defense Live Script — 6 phút)

> 💡 **Mẹo trước khi lên bục demo:** Khởi động API với biến môi trường `BOOKING_HOLD_MINUTES_OVERRIDE=1` để rút thời gian giữ chỗ từ `10 phút` xuống **`1 phút`**, giúp hội đồng nhìn thấy cơ chế tự động hết hạn và hoàn tiền thanh toán trễ ngay lập tức!

```bash
# Linux / macOS
BOOKING_HOLD_MINUTES_OVERRIDE=1 THROTTLE_LIMIT=1000 npm run start:dev -w @pickleslot/api

# Windows PowerShell
$env:BOOKING_HOLD_MINUTES_OVERRIDE="1"; $env:THROTTLE_LIMIT="1000"; npm run start:dev -w @pickleslot/api
```

### Bước 1 — Race Condition & Realtime Calendar (2 tab Mobile cạnh nhau)
1. Mở 2 cửa sổ trình duyệt (cửa sổ thường + ẩn danh), đăng nhập `player1@pickleslot.vn` và `player2@pickleslot.vn`.
2. Cả 2 cùng mở `/venues/thao-dien-pickleball-club` → chọn cùng ngày, cùng `Court 1`, cùng khung `18:00 – 19:00`.
3. Nhập mã `PICKLE50` để thấy giá tính theo thời gian thực (bảng giá giờ cao điểm + giảm giá voucher).
4. Bấm **Giữ chỗ ngay** đồng thời ở cả 2 tab:
   - Tab thắng chuyển sang `/mock-pay/[paymentCode]` với mã VietQR giả lập và đồng hồ đếm ngược **01:00**.
   - Tab thua nhận lỗi `409 Conflict` rõ ràng và **lưới sân tự động đổi màu vàng ("Đang giữ chỗ") qua Socket.IO** không cần F5.

### Bước 2 — Chứng minh Webhook Idempotency (`DUPLICATE_X3`)
1. Trên trang `/mock-pay/[paymentCode]` của Tab thắng, bấm nút **"Demo: Gửi trùng Webhook x3 đồng thời"** (`DUPLICATE_X3`).
2. Giải thích với hội đồng: hệ thống ký HMAC-SHA256 và bắn **3 webhook trùng `eventId` song song** (`Promise.all`). Kết quả trả về hiển thị đúng **1 lần `CONFIRMED`** và **2 lần `idempotent: true`**, đơn chuyển `CONFIRMED`, ô sân trên Tab 2 đổi màu xanh realtime.

### Bước 3 — Chứng minh Auto-Expiration & Late-Payment Reconciliation
1. Tạo thêm 1 đơn giữ chỗ mới (thời hạn 1 phút nhờ `BOOKING_HOLD_MINUTES_OVERRIDE=1`), **không thanh toán** và chờ đồng hồ đếm về `00:00`.
2. Đúng mốc hết hạn, **BullMQ Delayed Worker** (được bảo vệ bởi Cron Sweeper) tự chuyển đơn sang `EXPIRED`, giải phóng slot realtime trên lịch và hoàn `used_count` voucher.
3. Ngay trên trang Mock VietQR của đơn đã `EXPIRED`, bấm **"Demo bảo vệ: Giả lập Webhook thanh toán muộn (sau khi hết hạn)"**:
   - Hệ thống **từ chối hồi sinh booking** (bảo vệ slot đã nhả cho người khác), đánh dấu thanh toán là `LATE_PAYMENT_NEEDS_REFUND`.
4. Đăng nhập `admin@pickleslot.vn` → vào `/admin/reconciliation` → thấy ngay cảnh báo giao dịch thanh toán trễ → bấm **Xác nhận đã hoàn tiền (`REFUNDED`)**.

### Bước 4 — Chứng minh tải đồng thời thực tế bằng `k6` (Terminal)
Chạy trực tiếp bộ 3 kịch bản `k6` bằng Docker (`grafana/k6`) — xem chi tiết lệnh trong [scripts/load-test/README.md](scripts/load-test/README.md):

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

---

## 📊 Kết quả Kiểm thử & Benchmark thực tế

Toàn bộ kết quả dưới đây được đo thực tế trên PostgreSQL 16 + Redis 7 + built NestJS API (`apps/api/dist/main.js`) + Next.js 15 production build:

### 1. Bộ kiểm thử tự động & Build (Automated Verification)

| Workspace / Hạng mục | Lệnh chạy | Kết quả thực tế |
| --- | --- | --- |
| `@pickleslot/shared` Unit Tests | `npm test -w @pickleslot/shared` | **1 suite · 9/9 passed** |
| `@pickleslot/api` Unit Tests | `npm test -w @pickleslot/api` | **4 suites · 28/28 passed** |
| `@pickleslot/api` Integration Tests | `npm run test:int -w @pickleslot/api` | **3 suites · 16/16 passed** (Redis Lua, DB `23P01`/`23514`/`23505`, Concurrency Race & Redis Bypass) |
| `@pickleslot/api` E2E Tests | `npm run test:e2e -w @pickleslot/api` | **8 suites · 50/50 passed** (Auth, Venues, Availability, Promotions, Bookings, Webhooks, Analytics, Health) |
| `@pickleslot/web` Unit Tests | `npm test -w @pickleslot/web` | **6 suites · 33/33 passed** |
| **Tổng cộng Automated Tests** | Toàn bộ workspaces | **22 suites · 136/136 passed (100%)** |
| `@pickleslot/web` ESLint | `npm run lint -w @pickleslot/web` | **0 errors, 0 warnings** |
| Production Builds | `npm run build -w @pickleslot/api` & `@pickleslot/web` | **PASS** (API Nest build + Web 18/18 routes compiled) |

### 2. Bộ kiểm thử chịu tải & tranh chấp `k6` (`grafana/k6` Docker vs Local API)

| Kịch bản (`scripts/load-test/`) | Tải đồng thời | Kết quả thực tế (Counters & DB Teardown Check) | HTTP 5xx | Độ trễ Avg / **p95** | Trạng thái |
| --- | --- | --- | :---: | :---: | :---: |
| [`booking-race.js`](scripts/load-test/booking-race.js) | **100 VUs** cùng đặt **1 slot duy nhất** | `created_201 = 1`, `conflict_409 = 99`, DB active bookings = **1**, Checks **200/200 (100%)** | **0** | `215.67ms` / **`237.72ms`** | ✅ PASS |
| [`voucher-oversell.js`](scripts/load-test/voucher-oversell.js) | **100 VUs** đặt **100 slot khác nhau**, chung 1 voucher (`maxUses = 10`) | `created_201 = 10`, `conflict_409 = 90`, DB `usedCount = 10 / 10`, Checks **200/200 (100%)** | **0** | `880.00ms` / **`1.09s`** | ✅ PASS |
| [`webhook-idempotency.js`](scripts/load-test/webhook-idempotency.js) | **10 VUs** gửi song song **cùng 1 HMAC webhook `eventId`** | `ok_200 = 10`, `processed_once = 1`, `idempotent_replays = 9`, Booking `CONFIRMED` / `SUCCEEDED`, Checks **40/40 (100%)** | **0** | `47.62ms` / **`66.58ms`** | ✅ PASS |

---

## 📚 Tài liệu thiết kế liên quan

- [GLOSSARY.md](GLOSSARY.md) — Ngôn ngữ chung của domain (Ubiquitous Language)
- [ADR-0001: Hybrid Two-Layer Concurrency Control & Dual Expiry](docs/adr/0001-hybrid-concurrency-control.md)
- [ADR-0002: Webhook Signature Verification, Idempotency & Late Payment Handling](docs/adr/0002-webhook-idempotency-and-late-payment.md)
- [scripts/load-test/README.md](scripts/load-test/README.md) — Hướng dẫn chi tiết chạy bộ kiểm thử `k6`
