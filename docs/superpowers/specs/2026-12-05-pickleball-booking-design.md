# Thiết Kế Hệ Thống Đặt Sân Pickleball — PickleSlot

**Ngày:** 2026-12-05  
**Repository đích:** `https://github.com/Huysadboy2610/Website.git` (hiện đang trống)  
**Trạng thái:** Đã qua rà soát kỹ thuật — chờ bạn phê duyệt

---

## 1. Mục tiêu & Lý do xây dựng (Intent & Why)

Xây dựng một nền tảng đặt sân Pickleball nhiều cụm sân (**PickleSlot**) phục vụ hai mục tiêu song song:
1. **Đồ án chuyên sâu:** Chứng minh năng lực giải quyết các bài toán backend thực tế khó — đặc biệt là **xử lý đồng thời (concurrency)** chống trùng lịch tuyệt đối, **webhook thanh toán có chữ ký & idempotency**, **tự động giải phóng tài nguyên quá hạn**, và **cập nhật trạng thái realtime**.
2. **Dự án điểm nhấn cho CV:** Có kiến trúc sạch (deep modules, ranh giới rõ ràng), giao diện đặt lịch mobile-first đẹp mắt, kịch bản load test (`k6`) định lượng được kết quả (0% double-booking dưới 100 request đồng thời), chạy được ngay bằng một lệnh Docker Compose.

### Mục tiêu cốt lõi (Goals)
- **0% Double-Booking:** Hai hay nhiều người bấm đặt cùng một sân trong khoảng thời gian giao nhau không bao giờ cùng thành công, kể cả khi Redis bị khởi động lại hoặc chịu tải đồng thời lớn.
- **Đầy đủ 3 vai trò thực tế:** `ADMIN` (quản trị nền tảng), `OWNER` (chủ cụm sân), `CUSTOMER` (người đặt sân) với phân quyền chặt ở cả tầng route lẫn sở hữu tài nguyên (resource ownership).
- **Chương trình Khuyến mãi / Đợt Sale (`Promotions`):** Hỗ trợ cả đợt giảm giá tự động (`AUTO_CAMPAIGN` — hiện badge SALE & giá gạch ngang trên lịch) lẫn mã săn sale giới hạn lượt (`VOUCHER_CODE` — chống oversell nguyên tử trong DB transaction và tự hoàn lượt khi đơn quá hạn/hủy).
- **Vòng đời thanh toán hoàn chỉnh (giả lập):** Tạo booking giữ chỗ tạm → trang cổng thanh toán giả lập → webhook ký HMAC + chống xử lý trùng → tự động hủy & nhả sân đúng hạn.
- **Trải nghiệm lịch trực quan trên mobile:** Lưới lịch theo ngày/sân/khung giờ rõ trạng thái (Trống / Đang giữ chỗ / Đã đặt / Bảo trì), cập nhật realtime qua WebSocket, thao tác chọn khung liên tiếp mượt trên màn hình 375px.
- **Dễ demo & chứng minh lúc bảo vệ:** Có sẵn seed data thực tế, màn hình cổng thanh toán giả lập hỗ trợ nút "gửi lặp webhook x3", cấu hình thời gian giữ chỗ linh hoạt (mặc định 10 phút, có thể chỉnh 1 phút khi demo), và bộ kịch bản `k6` đo race condition.

### Ngoài phạm vi (Non-Goals)
- Không tích hợp cổng thanh toán thật (VNPay/MoMo/SePay production merchant) — chỉ giả lập đầy đủ giao thức webhook chuẩn production.
- Không làm ứng dụng native iOS/Android (chỉ làm web mobile-first responsive).
- Không làm tính năng mạng xã hội (ghép kèo, chat nhóm, bảng xếp hạng DUPR), tích điểm thành viên phức tạp, cộng dồn nhiều khuyến mãi trên cùng 1 đơn (v1: mỗi booking áp dụng tối đa 1 khuyến mãi), hay đặt nhiều sân khác nhau trong cùng một giỏ hàng (v1: mỗi booking gồm 1 sân và 1 khoảng thời gian liên tục).
- Không làm đặt lịch lặp cố định tự động theo tháng/quý trong v1 (có thể mở rộng ở v2).

### Điều cấm kỵ (Anti-Goals)
- **Không dựa hoàn toàn vào Redis để đảm bảo tính duy nhất** (mất dữ liệu/split-brain sẽ gây trùng lịch — dễ bị hội đồng bắt lỗi).
- **Không xử lý trạng thái booking theo kiểu "read-then-write" không khóa** ở tầng ứng dụng.
- **Không cho phép webhook đến muộn tự ý xác nhận một booking đã `EXPIRED`** (gây trùng lịch với người đặt sau).
- **Không dựng giao diện kiểu template CRUD sơ sài** hoặc vỡ layout trên điện thoại 375px.

---

## 2. Ràng buộc hệ thống (Constraints)

- **Tech stack (người dùng đã chọn):**
  - Backend: **NestJS** (TypeScript), REST API + Socket.IO Gateway.
  - Frontend: **Next.js** (App Router, TypeScript), Tailwind CSS + shadcn/ui + Phosphor Icons (`@phosphor-icons/react`).
  - Database: **PostgreSQL 16** (bắt buộc bật extension `btree_gist`), truy cập qua **Prisma ORM** + raw SQL migrations cho ràng buộc `EXCLUDE USING gist` và `SELECT ... FOR UPDATE`.
  - Cache / Lock / Queue / Pub-Sub: **Redis 7** + **BullMQ**.
  - Monorepo: **pnpm workspaces** (`apps/api`, `apps/web`, `packages/shared`, `scripts/load-test`).
  - Runtime local: **Docker Compose** (PostgreSQL 16 + Redis 7), hỗ trợ chạy full stack + seed data nhanh chóng.
- **Múi giờ & Tiền tệ:**
  - Mọi mốc thời gian lưu ở PostgreSQL dạng `TIMESTAMPTZ` (UTC). Hiển thị và áp dụng bảng giá theo múi giờ cụm sân (mặc định `Asia/Ho_Chi_Minh`, UTC+7).
  - Tiền tệ lưu bằng số nguyên **VND** (`INTEGER`, không dùng float).
- **Kiểm thử & Chứng minh:**
  - Unit test + Integration test (Jest + Supertest với PostgreSQL & Redis thật trong Docker) cho lõi concurrency đặt sân, chống oversell voucher, webhook HMAC/idempotency, và auto-expiration.
  - Kịch bản `k6` bắn 100 VU đồng thời vào cùng 1 slot, 100 VU săn 10 mã Flash Sale đồng thời, và 10 webhook trùng lặp đồng thời.

---

## 3. Các phương án kiến trúc đã cân nhắc (Approaches)

| Tiêu chí | Hướng 1: Phòng thủ 2 lớp (Hybrid) — **ĐÃ CHỌN** | Hướng 2: Database-First (Slot rời rạc + Pessimistic Lock) | Hướng 3: Redis-First (Hold trên RAM + Ghi DB sau) |
|---|---|---|---|
| **Mô hình lịch** | Khoảng thời gian liên tục (`tstzrange`) | Sinh sẵn từng dòng slot 30/60 phút | Key Redis theo slot (`SET NX EX`) |
| **Chống trùng lịch** | Lớp 1: Redis Lua Lock (chặn nhanh) + Lớp 2: PostgreSQL `EXCLUDE USING gist` (chốt cứng) | `SELECT ... FOR UPDATE` theo thứ tự ID tăng dần | Duy nhất Redis TTL, ghi DB khi paid |
| **Hủy quá hạn** | BullMQ delayed job chính xác + Cron dự phòng mỗi 1 phút | Cron quét DB + lazy check khi lock | Tự hủy bằng Redis TTL |
| **Đánh đổi** | Nhiều thành phần hơn (Redis + BullMQ + `btree_gist`), nhưng an toàn tuyệt đối kể cả khi Redis sập và rất "đắt giá" khi bảo vệ đồ án/CV | Đơn giản hơn nhưng kém linh hoạt khi đổi khung giờ mở cửa và ít thể hiện chiều sâu Redis/Queue | Tốc độ cao nhưng mất lịch sử đơn pending/expired, rất khó xử lý edge case webhook về chậm |

**Lý do chọn Hướng 1:** Đáp ứng đúng yêu cầu "đồ án chuyên sâu + đẹp CV" — giải thích rành mạch cơ chế phòng thủ nhiều lớp (fast-fail ở Redis, correctness guarantee ở PostgreSQL), có đầy đủ hàng đợi trễ (BullMQ), realtime (Socket.IO + Redis adapter) và không có điểm yếu về mất dữ liệu khi Redis gặp sự cố.

---

## 4. Ngôn ngữ miền nghiệp vụ (Domain Model & Glossary)

*(Sẽ lưu thành `GLOSSARY.md` ở thư mục gốc repo theo chuẩn `domain-modeling`, kèm ADR `docs/adr/0001-hybrid-concurrency-control.md`)*

- **User:** Tài khoản đăng nhập hệ thống, mang đúng một vai trò: `CUSTOMER`, `OWNER`, hoặc `ADMIN`.
- **Venue (Cụm sân):** Một địa điểm kinh doanh Pickleball thuộc một `OWNER`, có địa chỉ, giờ mở/đóng cửa (`openTime`, `closeTime`), trạng thái kiểm duyệt (`PENDING_APPROVAL`, `APPROVED`, `SUSPENDED`).
- **Court (Sân lẻ):** Một sân Pickleball cụ thể trong một `Venue` (trong nhà / ngoài trời, mặt sân), là đơn vị tài nguyên được khóa khi đặt lịch.
- **PricingRule (Quy tắc giá):** Đơn giá theo giờ (VND/giờ) áp dụng cho một `Court` (hoặc mặc định toàn `Venue`) theo loại ngày (`WEEKDAY` / `WEEKEND`) và khung giờ (ví dụ giờ thường 06:00–17:00, giờ vàng 17:00–22:00).
- **CourtBlock (Lịch chặn):** Khoảng thời gian một `Court` không cho đặt online (do bảo trì, giải đấu, hoặc chủ sân ghi nhận khách đặt trực tiếp/walk-in).
- **Booking (Đơn đặt sân):** Yêu cầu sử dụng một `Court` trong một khoảng thời gian liên tục `[startTime, endTime)`. Có mã hiển thị thân thiện (vd `PKB-261205-A1B2`) và trạng thái theo máy trạng thái chuẩn.
- **Promotion (Đợt Sale / Khuyến mãi):** Chương trình giảm giá có thời hạn thuộc một trong hai loại: `AUTO_CAMPAIGN` (giảm trực tiếp theo đợt sale trên lịch) hoặc `VOUCHER_CODE` (mã giảm giá có giới hạn tổng lượt `max_uses` và giới hạn theo người dùng `per_user_limit`). Do `ADMIN` (áp dụng toàn nền tảng) hoặc `OWNER` (áp dụng riêng cho cụm sân của mình) tạo.
- **PromotionRedemption (Lượt áp dụng khuyến mãi):** Bản ghi 1-1 gắn với `Booking`, theo dõi vòng đời lượt khuyến mãi (`RESERVED` → `CONSUMED` hoặc `RELEASED`) để chống vượt hạn mức và hoàn lượt chính xác khi đơn hết hạn/hủy.
- **PaymentTransaction (Giao dịch thanh toán):** Bản ghi một lần thu/hoàn tiền gắn với `Booking` (giả lập cổng thanh toán).
- **WebhookEvent (Sự kiện webhook):** Nhật ký bất biến các thông báo từ cổng thanh toán, định danh duy nhất bằng `providerEventId` để đảm bảo idempotency.

---

## 5. Kiến trúc Module Sâu (Deep Modules & Seams)

Áp dụng nguyên lý **deep modules** (giao diện gọi nhỏ gọn, ẩn phức tạp bên trong, cô lập các seam có ít nhất 2 adapter thực tế để test dễ dàng):

```
apps/
├── api/                         # NestJS Modular Monolith
│   └── src/
│       ├── modules/
│       │   ├── auth/            # JWT access/refresh rotation, Argon2, RBAC Guards
│       │   ├── venues/          # Venue approval (Admin), Court & PricingRule & CourtBlock CRUD (Owner)
│       │   ├── promotions/      # Auto Sale Campaigns & Voucher Codes CRUD, preview tính giảm giá, anti-oversell & hoàn lượt
│       │   ├── availability/    # Tính lưới lịch trống theo ngày (gộp OperatingHours + Pricing + Auto Sale + Bookings + Blocks)
│       │   ├── bookings/        # Deep module lõi: holdSlot(), confirmBooking(), cancelBooking(), expireBooking()
│       │   ├── payments/        # Mock checkout page API + HMAC Webhook receiver + Idempotency
│       │   ├── realtime/        # Socket.IO Gateway (room venue:{id}:date:{YYYY-MM-DD}) + Redis Pub/Sub adapter
│       │   └── analytics/       # Thống kê doanh thu, tỷ lệ lấp đầy (Owner & Admin)
│       └── common/              # PrismaService, RedisService, Exception filters, Rate limit
├── web/                         # Next.js App Router (Mobile-First UI)
│   └── src/
│       ├── app/
│       │   ├── (public)/        # Trang chủ tìm sân, chi tiết cụm sân + Lưới lịch đặt sân mobile
│       │   ├── mock-pay/[code]/ # Trang cổng thanh toán giả lập (QR mock + đếm ngược + nút test webhook lặp)
│       │   ├── my-bookings/     # Lịch sử đặt sân & hủy lịch của Khách
│       │   ├── owner/           # Dashboard Chủ sân (quản lý sân, bảng giá, chặn lịch, đợt sale cụm sân, lịch trực quan, cảnh báo late-payment chỉ đọc, doanh thu)
│       │   └── admin/           # Dashboard Admin (duyệt cụm sân, người dùng, đợt sale toàn sàn, đối soát & xác nhận hoàn tiền late-payment)
│       └── components/
packages/
└── shared/                      # Zod schemas, DTO types, BookingStatus enum, time/price helpers dùng chung
scripts/
└── load-test/                   # k6 concurrency & webhook idempotency scripts
```

### Các Seam chính (Interfaces cho khả năng test & thay thế)
1. **`SlotLockPort`**: `acquire(courtId, buckets, ttlMs) -> LockHandle | null` và `release(handle)`.
   - Adapter 1: `RedisSlotLockAdapter` (Lua script atomic lock & compare-and-delete).
   - Adapter 2: `InMemorySlotLockAdapter` (dùng trong unit test và để test kịch bản "Redis bỏ lọt lock → PostgreSQL vẫn chặn được").
2. **`ExpirationSchedulerPort`**: `scheduleExpiration(bookingId, expiresAt)` và `cancelExpiration(bookingId)`.
   - Adapter 1: `BullMqExpirationAdapter`.
   - Adapter 2: `NoopExpirationAdapter` (cho unit test).
3. **`RealtimeBroadcasterPort`**: `broadcastCourtSlotUpdated(payload)`.
   - Adapter 1: `SocketIoRealtimeAdapter` (có Redis adapter).
   - Adapter 2: `InMemoryRealtimeAdapter` (kiểm chứng event phát ra trong integration test).

---

## 6. Thiết kế Cơ sở dữ liệu & Máy trạng thái

### Bảng dữ liệu chính (PostgreSQL 16)
- `users`: `id (uuid)`, `email (unique)`, `password_hash`, `full_name`, `phone`, `role (CUSTOMER|OWNER|ADMIN)`, `is_active`, `created_at`.
- `refresh_tokens`: `id`, `user_id`, `token_hash`, `expires_at`, `revoked_at`.
- `venues`: `id`, `owner_id`, `name`, `slug (unique)`, `address`, `district`, `city`, `description`, `open_time (TIME)`, `close_time (TIME)`, `timezone (default 'Asia/Ho_Chi_Minh')`, `status (PENDING_APPROVAL|APPROVED|SUSPENDED)`, `hold_minutes (default 10)`, `created_at`.
- `courts`: `id`, `venue_id`, `name`, `surface_type (INDOOR|OUTDOOR|COVERED)`, `is_active`, `display_order`.
- `pricing_rules`: `id`, `venue_id`, `court_id (nullable = mặc định toàn venue)`, `day_type (WEEKDAY|WEEKEND)`, `start_time (TIME)`, `end_time (TIME)`, `price_per_hour_vnd (INT)`.
  - **Quy tắc chống chồng lấn & phủ kín (Our Call):** Không cho phép 2 `pricing_rules` giao nhau thời gian trong cùng phạm vi `(venue_id, court_id, day_type)`. Bảng giá mặc định toàn cụm sân (`court_id IS NULL`) **bắt buộc phủ kín 100%** khung `[open_time, close_time)` cho cả `WEEKDAY` và `WEEKEND` (cập nhật theo dạng thay thế trọn lịch ngày qua `PUT`, là điều kiện tiên quyết trước khi Admin duyệt cụm sân sang `APPROVED`). Bảng giá riêng cho từng sân (`court_id != NULL`) là tùy chọn: tính giá theo từng bucket 30 phút — nếu có rule riêng cho sân ở bucket đó thì dùng rule riêng, ngược lại fallback về rule mặc định của cụm sân.
- `court_blocks`: `id`, `court_id`, `created_by`, `reason (MAINTENANCE|WALK_IN|TOURNAMENT)`, `note`, `start_time (TIMESTAMPTZ)`, `end_time (TIMESTAMPTZ)`, `time_range (TSTZRANGE GENERATED ALWAYS AS (tstzrange(start_time, end_time, '[)')) STORED)`.
- `bookings`:
  - `id (uuid)`, `code (unique)`, `court_id`, `venue_id`, `customer_id`, `start_time (TIMESTAMPTZ)`, `end_time (TIMESTAMPTZ)`.
  - `time_range (TSTZRANGE GENERATED ALWAYS AS (tstzrange(start_time, end_time, '[)')) STORED)`.
  - `subtotal_price_vnd (INT)`, `discount_amount_vnd (INT, default 0)`, `total_price_vnd (INT)`, `applied_promotion_id (uuid, nullable)`, `price_breakdown (JSONB)`.
  - `status (PENDING_PAYMENT | CONFIRMED | EXPIRED | CANCELLED)`.
  - `expires_at (TIMESTAMPTZ)`, `confirmed_at`, `cancelled_at`, `cancel_reason`.
  - `idempotency_key (VARCHAR, nullable, UNIQUE với customer_id)` — chống double-click nút "Đặt sân" từ cùng một người dùng.
  - **Ràng buộc chống trùng lịch tuyệt đối (Exclusion Constraint):**
    ```sql
    CREATE EXTENSION IF NOT EXISTS btree_gist;

    ALTER TABLE bookings
    ADD CONSTRAINT bookings_no_overlapping_active_slots
    EXCLUDE USING gist (
      court_id WITH =,
      time_range WITH &&
    )
    WHERE (status IN ('PENDING_PAYMENT', 'CONFIRMED'));
    ```
- `promotions`:
  - `id (uuid)`, `venue_id (uuid, nullable — NULL = toàn nền tảng; NOT NULL = riêng cụm sân)`, `created_by (uuid)`.
  - `type (AUTO_CAMPAIGN | VOUCHER_CODE)`, `code (VARCHAR, nullable — chuẩn hóa UPPERCASE, UNIQUE toàn cục khi `code IS NOT NULL`)`.
  - `name`, `description`, `discount_type (PERCENTAGE | FIXED_VND)`, `discount_value (INT — 1..90 nếu PERCENTAGE; > 0 nếu FIXED_VND)`, `max_discount_vnd (INT, nullable)`, `min_booking_amount_vnd (INT, default 0)`.
  - `max_uses (INT, nullable)`, `used_count (INT, default 0)`, `per_user_limit (INT, default 1)`.
  - `starts_at (TIMESTAMPTZ)`, `ends_at (TIMESTAMPTZ)`, `is_active (BOOLEAN, default true)`, `created_at`.
  - **Ràng buộc chống vượt hạn mức ở tầng DB:**
    ```sql
    ALTER TABLE promotions
    ADD CONSTRAINT promotions_used_count_within_limit
    CHECK (used_count >= 0 AND (max_uses IS NULL OR used_count <= max_uses));
    ```
- `promotion_redemptions`:
  - `id (uuid)`, `promotion_id (uuid)`, `booking_id (uuid, UNIQUE)`, `customer_id (uuid)`, `discount_amount_vnd (INT)`, `status (RESERVED | CONSUMED | RELEASED)`, `created_at`, `released_at (TIMESTAMPTZ, nullable)`.
  - Partial index trên `(promotion_id, customer_id) WHERE status IN ('RESERVED', 'CONSUMED')` để đếm `per_user_limit` tức thời.
- `payment_transactions`: `id`, `booking_id`, `payment_code (unique)`, `amount_vnd`, `provider (MOCK_VIETQR)`, `status (PENDING|SUCCEEDED|FAILED|LATE_PAYMENT_NEEDS_REFUND|REFUNDED)`, `paid_at`, `raw_payload (JSONB)`.
- `webhook_events`: `id`, `provider`, `provider_event_id (UNIQUE)`, `signature`, `payload (JSONB)`, `processed_at`, `result_status`.

### Máy trạng thái Booking
```
                  (Tạo hold)
                      │
                      ▼
             ┌─────────────────┐
    ┌────────│ PENDING_PAYMENT │────────┐
    │        └─────────────────┘        │
    │ (Webhook OK                       │ (BullMQ hết giờ
    │  trước expires_at)                │  hoặc Cron quét)
    ▼                                   ▼
┌───────────┐                      ┌─────────┐
│ CONFIRMED │                      │ EXPIRED │ (nhả sân)
└───────────┘                      └─────────┘
    │                                   ▲
    │ (Khách hủy >= 2h trước giờ chơi   │ (Khách chủ động hủy
    │  hoặc Chủ sân/Admin hủy bất kỳ)   │  khi đang PENDING_PAYMENT
    ▼                                   │  hoặc Webhook báo FAILED
┌───────────┐                           │  → CANCELLED, nhả sân ngay)
│ CANCELLED │◄──────────────────────────┘
└───────────┘
```
*Lưu ý:* `EXPIRED` và `CANCELLED` là trạng thái kết thúc (terminal), không nằm trong điều kiện `WHERE` của Exclusion Constraint nên khung giờ đó **tự động được giải phóng ngay lập tức** cho người khác đặt.

---

## 7. Luồng Kỹ Thuật Trọng Tâm (Core Flows)

### 7.1. Luồng đặt sân & Chống Concurrency 2 lớp
1. **Kiểm tra đầu vào:** `startTime < endTime`, chia hết cho bội số **30 phút**, thời lượng tối thiểu **60 phút** và tối đa **240 phút**, nằm trong giờ mở/đóng cửa cụm sân, không ở quá khứ, sân đang `is_active = true` và cụm sân `APPROVED`.
2. **Idempotency người dùng:** Nếu gửi kèm header `Idempotency-Key` đã tồn tại cho `customer_id` đó, trả về chính booking đã tạo (tránh double-click trên mạng mobile chập chờn).
3. **Lớp 1 — Redis Lock (Fast-Fail):** Tách `[startTime, endTime)` thành các bucket 30 phút (vd 18:00–19:30 → 3 bucket), chạy **Lua script** khóa nguyên tử tất cả bucket với TTL ngắn (5 giây) và token ngẫu nhiên duy nhất cho request hiện tại. Nếu bất kỳ bucket nào đang bị giữ → trả ngay `409 Conflict` (`SLOT_BEING_HELD`).
4. **Lớp 2 — PostgreSQL Transaction (Source of Truth):**
   - Kiểm tra không giao nhau với `court_blocks` (`time_range && tstzrange($start, $end, '[)')`). Nếu vướng → `409 Conflict` (`SLOT_BLOCKED`).
   - Tính giá gốc (`subtotal_price_vnd`) chính xác từng đoạn 30 phút theo `pricing_rules` (hỗ trợ đặt vắt ngang từ giờ thường sang giờ vàng, vd 16:30–18:00).
   - **Áp dụng Khuyến mãi & Chống Oversell nguyên tử (trong cùng transaction):**
     - Nếu khách gửi `voucherCode`: khóa dòng khuyến mãi bằng `SELECT ... FROM promotions WHERE code = UPPER($code) FOR UPDATE`, kiểm tra `is_active = true`, trong thời hạn `[starts_at, ends_at)`, khớp phạm vi (`venue_id IS NULL OR venue_id = $venueId`), đạt `min_booking_amount_vnd`, `used_count < max_uses` (nếu có giới hạn), và số lượt đang `RESERVED`/`CONSUMED` của `customer_id` nhỏ hơn `per_user_limit`. Nếu không hợp lệ hoặc hết suất → rollback & trả `400`/`409` (`PROMOTION_INVALID` / `PROMOTION_EXHAUSTED` / `PROMOTION_USER_LIMIT_REACHED`).
     - Nếu khách không nhập mã: tự tìm `AUTO_CAMPAIGN` hợp lệ cho cụm sân còn lượt (nếu có giới hạn) và có mức giảm lớn nhất (hòa thì ưu tiên khuyến mãi của cụm sân rồi đến mới nhất); nếu chiến dịch tự động vừa hết lượt ngay lúc khóa `FOR UPDATE` thì tự động bỏ qua để không chặn khách đặt sân ở giá thường.
     - Tăng `used_count = used_count + 1` và tính `total_price_vnd = MAX(0, subtotal_price_vnd - discount_amount_vnd)`.
   - Thực hiện `INSERT INTO bookings (...)` với `status = 'PENDING_PAYMENT'` và `expires_at = NOW() + interval 'hold_minutes'` (nếu `total_price_vnd === 0` do giảm cố định >= giá gốc, xác nhận ngay `status = 'CONFIRMED'` trong cùng transaction mà không cần qua cổng thanh toán).
   - Nếu PostgreSQL ném lỗi `23P01` (`exclusion_violation`) → rollback toàn bộ (bao gồm cả `used_count` của khuyến mãi) và trả `409 Conflict` (`SLOT_ALREADY_TAKEN`).
   - Ghi `promotion_redemptions(status = 'RESERVED' | 'CONSUMED')` nếu có khuyến mãi và tạo bản ghi `payment_transactions` trạng thái `PENDING` (khi `total_price_vnd > 0`).
5. **Giải phóng Redis lock trong `finally`:** Dùng Lua script chỉ xóa key nếu giá trị trùng khớp token của request này.
6. **Hậu xử lý:**
   - Đẩy job trễ lên BullMQ: `expire-booking` với `delay = expires_at - NOW()`, `jobId = expire:{bookingId}`.
   - Phát sự kiện Socket.IO `court.slot.updated` tới room `venue:{venueId}:date:{YYYY-MM-DD}`.

### 7.2. Luồng Giả lập Thanh toán & Webhook Bảo mật
1. Khách được chuyển đến `/mock-pay/[paymentCode]` hiển thị thông tin sân, tổng tiền VND, mã QR giả lập, đồng hồ đếm ngược đến `expires_at`, và 3 nút thao tác:
   - **Thanh toán thành công**
   - **Thanh toán thất bại**
   - **Demo: Gửi trùng Webhook x3 đồng thời** (phục vụ trình diễn idempotency lúc bảo vệ)
2. Khi kích hoạt, server mock tạo payload `{ eventId, paymentCode, status, amountVnd, timestamp }`, ký `HMAC-SHA256(WEBHOOK_SECRET, rawBody)` gửi vào `POST /api/webhooks/mock-payment`.
3. Endpoint webhook xử lý:
   - Kiểm tra `X-Webhook-Timestamp` không quá 5 phút (chống replay attack).
   - Xác thực chữ ký bằng `crypto.timingSafeEqual` trên raw body. Sai chữ ký → `401 Unauthorized`.
   - Trong PostgreSQL transaction:
     - Ghi `webhook_events(provider_event_id)` — nếu đụng unique constraint (`23505`) → trả `200 OK { idempotent: true }` ngay lập tức.
     - Khóa bản ghi `bookings` bằng `SELECT ... FOR UPDATE`.
     - Nếu `status === 'PENDING_PAYMENT'` và `expires_at > NOW()`:
       - Nếu webhook báo `SUCCEEDED` và `amountVnd === booking.total_price_vnd`: cập nhật `bookings.status = 'CONFIRMED'`, `payment_transactions.status = 'SUCCEEDED'`, cập nhật `promotion_redemptions.status = 'CONSUMED'` (nếu có), hủy BullMQ delayed job, phát Socket.IO `CONFIRMED`.
       - Nếu webhook báo `FAILED` *(Our Call)*: cập nhật `payment_transactions.status = 'FAILED'`, chuyển ngay `bookings.status = 'CANCELLED'` (`cancel_reason = 'PAYMENT_FAILED'`), hoàn lượt khuyến mãi (`RELEASED` & `used_count - 1` nếu có), hủy BullMQ delayed job, phát Socket.IO `CANCELLED` để **nhả sân tức thì** (giữ quan hệ sạch 1:1 giữa booking và payment; khách muốn đặt lại thì tạo đơn mới, đồng thời rất trực quan khi demo realtime lúc bảo vệ).
     - **Edge case thanh toán muộn (Late Webhook):** Nếu `status` đã là `EXPIRED` hoặc `CANCELLED` (hoặc `expires_at <= NOW()`) khi webhook báo `SUCCEEDED` → **KHÔNG** chuyển sang `CONFIRMED` (tránh trùng lịch người đặt sau); ghi `payment_transactions.status = 'LATE_PAYMENT_NEEDS_REFUND'`. Nếu webhook `FAILED` đến sau khi booking đã `CONFIRMED`/`EXPIRED`/`CANCELLED` → giữ nguyên trạng thái hiện tại, chỉ ghi nhận vào `webhook_events` (`result_status = 'IGNORED_TERMINAL_STATE'`).

### 7.3. Luồng Tự động Hủy đơn Quá hạn (2 tầng)
- **Tầng chính (BullMQ Worker):** Kích hoạt đúng thời điểm `expires_at`. Chạy truy vấn nguyên tử:
  ```sql
  UPDATE bookings
  SET status = 'EXPIRED', cancel_reason = 'PAYMENT_TIMEOUT', updated_at = NOW()
  WHERE id = $1 AND status = 'PENDING_PAYMENT' AND expires_at <= NOW()
  RETURNING id, venue_id, court_id, start_time, end_time;
  ```
  Nếu có dòng được cập nhật → trong cùng transaction cập nhật `payment_transactions` sang `FAILED`, hoàn lượt khuyến mãi bằng truy vấn idempotent (`UPDATE promotion_redemptions SET status = 'RELEASED', released_at = NOW() WHERE booking_id = $1 AND status IN ('RESERVED', 'CONSUMED') RETURNING promotion_id` → giảm `used_count - 1`), rồi phát Socket.IO `EXPIRED` (nhả slot realtime trên giao diện người xem).
- **Tầng dự phòng (Cron Sweeper mỗi 1 phút):** Quét các booking `PENDING_PAYMENT` có `expires_at <= NOW()` theo batch (dùng khóa Redis leader lock để an toàn khi chạy nhiều instance API), chạy chung logic chuyển `EXPIRED` + hoàn lượt khuyến mãi, đảm bảo kể cả khi Redis bị xóa sạch queue thì sân & suất sale quá hạn vẫn được giải phóng trong vòng <= 60 giây.
- **Hoàn lượt khi hủy đơn (`cancelBooking`):** Khi Khách/Chủ sân/Admin hủy đơn (`PENDING_PAYMENT` hoặc `CONFIRMED` → `CANCELLED`), cùng logic `RESERVED|CONSUMED -> RELEASED` được chạy trong cùng transaction để hoàn lại lượt khuyến mãi đúng 1 lần (không bao giờ hoàn đúp).

---

## 8. Thiết kế Giao diện & Trải nghiệm Mobile-First (`ui-ux-pro-max`)

- **Phong cách:** Soft UI Evolution — sạch, hiện đại, độ tương phản cao (WCAG AA >= 4.5:1), hỗ trợ Light & Dark mode.
- **Hệ màu sắc (lấy cảm hứng mặt sân Pickleball):**
  - Primary (Mặt sân xanh dương): `#0284C7` (hover `#0369A1`).
  - Available / CTA (Xanh lá Pickleball): `#059669`.
  - Held / Pending Payment (Vàng hổ phách): `#D97706`.
  - Booked / Blocked (Xám trung tính): `#64748B`.
  - Error / Destructive: `#DC2626`.
  - Background sáng `#F0F9FF` / Card `#FFFFFF` / Chữ chính `#0F172A`.
- **Typography:** `Barlow Condensed` (tiêu đề mang chất thể thao, hỗ trợ tiếng Việt đầy đủ) + `Barlow` (nội dung & bảng giá).
- **Icon:** Dùng thống nhất **Phosphor Icons (`@phosphor-icons/react`)**, tuyệt đối không dùng emoji làm icon điều hướng/trạng thái.
- **Trải nghiệm Lưới lịch trên Mobile (375px+):**
  - Thanh chọn ngày vuốt ngang (14 ngày tới) có gắn nhãn T2–CN.
  - Hai chế độ xem linh hoạt trên mobile: (1) Chọn tab từng sân để xem lưới ô giờ to, dễ chạm (>= 44x44px), hoặc (2) Xem ma trận ngang cột sân × hàng giờ có cột giờ cố định bên trái.
  - Chạm ô bắt đầu và ô kết thúc (hoặc chạm các ô liên tiếp) để chọn khung giờ → thanh sticky ở đáy màn hình hiển thị ngay: tên sân, khung giờ, giá gốc gạch ngang + giá sau giảm (nếu đang trong đợt `AUTO_CAMPAIGN`), ô nhập mã voucher (tùy chọn, bấm "Áp dụng" để preview giá giảm ngay), và nút **"Giữ chỗ ngay"**.
  - Trang chủ và danh sách cụm sân có dải thông báo **"Đang có đợt Sale"** và badge giảm giá (vd `-20%`) rõ ràng cho các cụm sân đang chạy `AUTO_CAMPAIGN`.
  - Khi người khác vừa giữ/đặt/hủy một ô, ô đó đổi màu và nháy viền nhẹ theo thời gian thực qua WebSocket mà không cần tải lại trang.
  - Nếu 2 người bấm cùng lúc, người thua cuộc nhận thông báo rõ ràng *"Khung giờ vừa có người giữ chỗ, vui lòng chọn khung khác"* và lưới tự làm mới ngay.

---

## 9. Quy tắc Nghiệp vụ & Các Quyết định Đề xuất (Our Calls)

Những quyết định cụ thể mình đề xuất mặc định (bạn có thể chỉnh lại nếu muốn):
1. **Bước nhảy khung giờ:** Bội số **30 phút**, tối thiểu **60 phút**, tối đa **240 phút** mỗi đơn.
2. **Thời gian giữ chỗ (Hold TTL):** Mặc định **10 phút** theo từng cụm sân (`venues.hold_minutes`), có biến môi trường ghi đè (vd `1` phút) để demo tự hủy nhanh trước hội đồng.
3. **Chính sách hủy lịch & hoàn tiền giả lập:**
   - Đơn `PENDING_PAYMENT`: Khách hủy tự do bất cứ lúc nào (nhả sân ngay); hoặc tự hủy ngay (`cancel_reason = 'PAYMENT_FAILED'`) khi nhận webhook `FAILED`.
   - Đơn `CONFIRMED` — Khách hủy: được hủy trước giờ chơi ít nhất **2 tiếng** (chuyển `CANCELLED`, giao dịch chuyển `REFUNDED` giả lập). Trong vòng < 2 tiếng không cho Khách tự hủy online.
   - Đơn `CONFIRMED` — Chủ sân (trong cụm sân của mình) hoặc Admin hủy: được hủy **bất kỳ lúc nào** (bỏ qua ngưỡng 2 tiếng), bắt buộc nhập `cancel_reason`, tự động đánh dấu `payment_transactions.status = 'REFUNDED'` và phát Socket.IO nhả sân.
   - **Đối soát thanh toán muộn (`LATE_PAYMENT_NEEDS_REFUND`):** Chỉ `ADMIN` có quyền bấm xác nhận đã hoàn tiền (`LATE_PAYMENT_NEEDS_REFUND -> REFUNDED`) tại `/admin/reconciliation`; `OWNER` chỉ có quyền xem (read-only) cảnh báo thuộc cụm sân của mình để nắm tình hình.
4. **Quyền đăng ký, quản lý cụm sân & ngưng hoạt động:**
   - **Đăng ký tài khoản công khai:** Hỗ trợ đăng ký trực tiếp vai trò `CUSTOMER` hoặc `OWNER` (tuyệt đối không cho đăng ký `ADMIN` qua API công khai). Cụm sân do `OWNER` mới tạo luôn ở trạng thái `PENDING_APPROVAL` và cần `ADMIN` duyệt (kèm điều kiện đã có ít nhất 1 sân và bảng giá mặc định phủ kín giờ mở cửa). Ngoài ra `ADMIN` có thể khóa/mở tài khoản (`is_active`) hoặc nâng quyền `CUSTOMER -> OWNER` tại `/admin/users`.
   - **Tạm ngưng cụm sân (`SUSPENDED`) hoặc tắt sân (`is_active = false`):** Cho phép thực hiện ngay để **chặn toàn bộ đơn đặt mới**, đồng thời **giữ nguyên các đơn `CONFIRMED` đã đặt trước đó** (không tự động hủy hàng loạt); giao diện sẽ hiển thị số lượng đơn sắp tới bị ảnh hưởng để Chủ sân/Admin chủ động liên hệ hoặc hủy từng đơn nếu cần.
   - Khi tạo `CourtBlock` (bảo trì / walk-in), hệ thống kiểm tra không đè lên booking `PENDING_PAYMENT` hoặc `CONFIRMED` đang tồn tại (báo lỗi rõ ràng nếu trùng).
5. **Quy tắc Đợt Sale & Voucher (`Promotions` — Our Call):**
   - Mỗi đơn áp dụng **tối đa 1 khuyến mãi** (không cộng dồn). Nếu khách chủ động nhập `voucherCode` hợp lệ thì áp dụng voucher đó (thay vì `AUTO_CAMPAIGN`); nếu không nhập mã thì hệ thống tự áp dụng `AUTO_CAMPAIGN` có mức giảm tốt nhất đang diễn ra.
   - `ADMIN` tạo được khuyến mãi toàn sàn (`venue_id = NULL`); `OWNER` chỉ tạo/bật-tắt khuyến mãi cho cụm sân của mình (`venue_id = <id>`).
   - Mã `VOUCHER_CODE` duy nhất trên toàn hệ thống (không phân biệt hoa/thường), `PERCENTAGE` tối đa 90%; nếu `FIXED_VND` đưa `total_price_vnd` về `0` thì booking được xác nhận thẳng `CONFIRMED` mà không cần gọi cổng thanh toán giả lập.
   - Seed sẵn 1 đợt `AUTO_CAMPAIGN` đang chạy (vd *"Khai trương mùa giải -15%"*) và 1 mã `VOUCHER_CODE` giới hạn lượt (vd `PICKLE50`, giảm 20% tối đa 50.000đ, giới hạn 10 lượt) để demo ngay.
6. **Tài khoản Seed sẵn cho Demo:**
   - Admin: `admin@pickleslot.vn`
   - Chủ sân 1 & 2: `owner1@pickleslot.vn`, `owner2@pickleslot.vn`
   - Khách 1 & 2: `player1@pickleslot.vn`, `player2@pickleslot.vn`

---

## 10. Bộ Chứng minh Chuyên sâu cho Đồ án & CV

1. **Kịch bản `k6` Race Condition (`scripts/load-test/booking-race.js`):**
   - 100 VU đồng thời gửi `POST /api/bookings` vào cùng `(courtId, startTime, endTime)`.
   - Tiêu chí đạt: đúng **1** response `201 Created`, **99** response `409 Conflict`, **0** response `5xx`, kiểm tra DB có đúng **1** booking active.
2. **Kịch bản `k6` Săn Sale Chống Oversell (`scripts/load-test/voucher-oversell.js`):**
   - 100 VU đặt 100 khung giờ khác nhau (không đụng sân) nhưng cùng áp dụng 1 mã `VOUCHER_CODE` có `max_uses = 10`.
   - Tiêu chí đạt: đúng **10** response `201 Created`, **90** response `409 Conflict` (`PROMOTION_EXHAUSTED`), `promotions.used_count === 10`, **0** response `5xx`.
3. **Kịch bản `k6` Webhook Idempotency (`scripts/load-test/webhook-idempotency.js`):**
   - 10 VU đồng thời gửi cùng 1 `providerEventId` đã ký HMAC hợp lệ.
   - Tiêu chí đạt: tất cả trả `200 OK`, chỉ **1** lần ghi `webhook_events`, `booking` xác nhận đúng 1 lần, không sinh giao dịch trùng.
4. **Kịch bản Fallback Proof (Integration Test):**
   - Tắt / giả lập Redis lock bỏ lọt cả 2 request đồng thời → chứng minh tầng PostgreSQL `EXCLUDE USING gist` vẫn chặn tuyệt đối và trả `409 Conflict`.
5. **Tài liệu kỹ thuật trong Repo:**
   - `GLOSSARY.md` (ngôn ngữ miền nghiệp vụ).
   - `docs/adr/0001-hybrid-concurrency-control.md` & `docs/adr/0002-webhook-idempotency-and-late-payment.md`.
   - `README.md` kèm sơ đồ kiến trúc Mermaid, kết quả benchmark `k6`, hướng dẫn chạy 1 lệnh.

---

## 11. Phần giao cho Builder quyết định (Left to the Builder)

- Cấu trúc chi tiết các file DTO, interceptor, pipe, và Prisma helper nội bộ.
- Thiết kế cụ thể mã nguồn CSS/Tailwind component miễn tuân thủ bảng màu, font, contrast >= 4.5:1 và touch target >= 44px ở Mục 8.
- Cấu hình ESLint, Prettier, tsconfig và script Docker Compose tối ưu cho local development trên Windows/Linux.
- Thứ tự chia task chi tiết trong bản Implementation Plan tiếp theo.
