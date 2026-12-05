# Kế Hoạch Triển Khai PickleSlot

> **Dành cho agent triển khai:** BẮT BUỘC DÙNG SUB-SKILL: Sử dụng `superpowers:subagent-driven-development` (khuyên dùng) hoặc `superpowers:executing-plans` để triển khai kế hoạch này theo từng task. Các bước dùng cú pháp checkbox (`- [ ]`) để theo dõi tiến độ.

**Mục tiêu (Goal):** Xây dựng **PickleSlot** — nền tảng đặt sân Pickleball nhiều cụm sân với cơ chế chống trùng lịch 2 lớp (Redis Lua lock + PostgreSQL `btree_gist` exclusion constraint), đợt sale & voucher chống vượt hạn mức (anti-oversell) nguyên tử, webhook thanh toán giả lập ký HMAC chống xử lý trùng, tự động hủy đơn quá hạn 2 tầng (BullMQ + Cron), cập nhật trạng thái realtime qua Socket.IO và giao diện lịch trực quan chuẩn mobile-first.

**Kiến trúc (Architecture):** Modular monolith NestJS API (`apps/api`) kết hợp ứng dụng web mobile-first Next.js App Router (`apps/web`) và thư viện dùng chung Zod/TypeScript (`packages/shared`) trong một pnpm monorepo sử dụng PostgreSQL 16 và Redis 7. Các thành phần concurrency, lập lịch hết hạn và realtime được cô lập sau các interface port gọn nhẹ (`SlotLockPort`, `ExpirationSchedulerPort`, `RealtimeBroadcasterPort`) đi kèm adapter chạy thật và adapter giả lập cho việc kiểm thử tự động.

**Tech Stack:** TypeScript, pnpm workspaces, NestJS 11, Next.js 15 (App Router), Tailwind CSS, shadcn/ui, Phosphor Icons (`@phosphor-icons/react`), Prisma ORM + raw SQL migrations, PostgreSQL 16 (`btree_gist`), Redis 7, BullMQ, Socket.IO (`@socket.io/redis-adapter`), Argon2, Jest, Supertest, k6, Docker Compose.

**Tài liệu thiết kế (Spec):** `docs/superpowers/specs/2026-12-05-pickleball-booking-design.md`

## Ràng Buộc Toàn Cục (Global Constraints)

- Repository đích: `https://github.com/Huysadboy2610/Website.git` (hiện đang trống; khởi tạo nhánh `main`).
- Cơ sở dữ liệu: PostgreSQL 16 bật `CREATE EXTENSION IF NOT EXISTS btree_gist;` và ràng buộc `EXCLUDE USING gist (court_id WITH =, time_range WITH &&) WHERE (status IN ('PENDING_PAYMENT', 'CONFIRMED'))`.
- Múi giờ & Tiền tệ: Mọi mốc thời gian lưu ở dạng `TIMESTAMPTZ` (UTC), nhưng giờ mở/đóng cửa và bảng giá `WEEKDAY`/`WEEKEND` luôn được tính theo `venue.timezone` (mặc định `Asia/Ho_Chi_Minh`, UTC+7); mọi số tiền VND lưu bằng số nguyên `INTEGER` (không dùng float).
- Lưới khung giờ & Giữ chỗ: Bước nhảy 30 phút, đặt tối thiểu 60 phút và tối đa 240 phút; thời gian giữ chỗ mặc định 10 phút (`venues.hold_minutes`), hỗ trợ biến môi trường `BOOKING_HOLD_MINUTES_OVERRIDE` để chỉnh nhanh khi demo (vd `1` phút).
- Phân quyền & Bảo mật: Mỗi tài khoản mang đúng 1 vai trò (`CUSTOMER | OWNER | ADMIN`); đăng ký công khai chỉ chấp nhận `CUSTOMER` hoặc `OWNER` (tuyệt đối không cho đăng ký `ADMIN`); băm mật khẩu bằng Argon2; JWT access token (15 phút) + HttpOnly refresh token xoay vòng (7 ngày, lưu dạng hash trong DB); kiểm tra quyền sở hữu tài nguyên (resource ownership) trên mọi thao tác ghi của `OWNER`/`CUSTOMER`.
- Khuyến mãi & Đợt Sale: Tối đa 1 khuyến mãi/đơn (không cộng dồn); `PERCENTAGE` nằm trong `1..90`, `FIXED_VND > 0`; ràng buộc DB `CHECK (used_count >= 0 AND (max_uses IS NULL OR used_count <= max_uses))`; hoàn lượt nguyên tử khi đơn `EXPIRED`/`CANCELLED`/`PAYMENT_FAILED`.
- Giao diện & Trải nghiệm (`ui-ux-pro-max`): Phong cách Soft UI Evolution, hỗ trợ Light + Dark mode (tương phản WCAG AA >= 4.5:1), Court Blue `#0284C7`, Available Emerald `#059669`, Held Amber `#D97706`, Booked Slate `#64748B`, Destructive Red `#DC2626`, font `Barlow Condensed` + `Barlow`, chỉ dùng Phosphor Icons (không dùng emoji làm icon), vùng chạm tối thiểu 44×44px, tương thích từ 375px đến 1440px.
- Bộ kiểm chứng: Unit + integration test chạy trên PostgreSQL/Redis thật trong Docker, kèm 3 kịch bản load test `k6` (tranh chấp đặt sân, săn sale chống oversell, chống trùng webhook).

## Trọng Tâm Review (Review Focus)

1. **Lệch ranh giới ngày UTC và `Asia/Ho_Chi_Minh` (UTC+7) khi tính giờ mở cửa & giá cuối tuần:** Đặt khung như `00:30–01:30` UTC+7 (tức `17:30–18:30` UTC ngày hôm trước) hoặc vắt qua nửa đêm Thứ 6 → Thứ 7 bắt buộc phải đối chiếu `open_time`/`close_time` và `WEEKDAY`/`WEEKEND` theo `venue.timezone`, không bao giờ theo giờ UTC của server. *(Gắn test tại Task 4)*
2. **Rò rỉ khóa một phần hoặc deadlock khi đặt nhiều khung giờ giao nhau:** Hai request đồng thời vào các khoảng thời gian đè nhau (`18:00–19:30` và `19:00–20:30`) phải khóa toàn bộ key Redis 30 phút bằng một Lua script nguyên tử (được tất cả hoặc không khóa key nào), chỉ mở khóa bằng Lua script kiểm tra đúng token, và tuyệt đối không giữ DB row lock trong khi chờ Redis/BullMQ. *(Gắn test tại Task 6 & Task 7)*
3. **Tranh chấp giữa webhook thanh toán đến muộn/lặp và tác vụ hủy quá hạn (BullMQ/Cron):** Nếu `expireBooking()` và `handleWebhook(SUCCEEDED)` chạy đồng thời sát mốc `expires_at`, khóa hàng `SELECT ... FOR UPDATE` trên `bookings` phải đảm bảo chỉ xảy ra đúng 1 kết cục (`CONFIRMED` + `CONSUMED` HOẶC `EXPIRED` + `LATE_PAYMENT_NEEDS_REFUND` + hoàn lượt `RELEASED` đúng 1 lần). *(Gắn test tại Task 8)*
4. **Body bị biến đổi làm sai chữ ký HMAC-SHA256 & tấn công phát lại (replay attack):** Xác thực chữ ký webhook phải chạy trên raw byte buffer gốc (`req.rawBody`) bằng `crypto.timingSafeEqual`, đồng thời từ chối timestamp lệch quá ±300 giây. *(Gắn test tại Task 8)*
5. **Lỗ hổng IDOR xuyên chủ sân/khách hàng & leo thang đặc quyền:** Gửi `{ role: "ADMIN" }` khi đăng ký công khai, `OWNER` sửa cụm sân/sân/khuyến mãi của chủ sân khác, hoặc `CUSTOMER` hủy đơn của người khác phải bị chặn với mã `400`/`403` và không làm thay đổi dữ liệu đích. *(Gắn test tại Task 3, Task 4, Task 5 & Task 7)*

---

## Lộ Trình GitHub Milestones & Issues (`Huysadboy2610/Website`)

### Bộ Label chuẩn cho Repository
- **Loại:** `feat`, `infra`, `security`, `testing`, `docs`
- **Phạm vi:** `area:shared`, `area:db`, `area:api`, `area:web`, `area:concurrency`, `area:load-test`
- **Ưu tiên:** `P0-critical`, `P1-high`, `P2-medium`
- **Quy ước nhánh & PR:** Mỗi issue tạo 1 nhánh `feat/issue-<số>-<slug>` (hoặc `chore/issue-<số>-<slug>`) và đóng issue qua `Closes #<số>` trong PR.

---

### Milestone 1: Nền Tảng, Ràng Buộc DB & Phân Quyền *(Mục tiêu: Tuần 1)*
> **Tiêu chí hoàn thành Milestone:** Chạy được Docker Compose (PostgreSQL 16 + Redis 7), migration ràng buộc `btree_gist`/`CHECK` xanh, seed đủ dữ liệu demo, đăng nhập/đăng ký/xoay vòng refresh token và phân quyền 3 vai trò chạy ổn định.

- **Issue #1 — `[Infra] Khởi tạo pnpm monorepo, Docker Compose, gói @pickleslot/shared, GLOSSARY & ADR`** *(Map: Task 1)*
  - **Labels:** `infra`, `docs`, `area:shared`, `P0-critical` · **Phụ thuộc:** Không · **Nhánh:** `chore/issue-1-monorepo-shared`
  - **Tiêu chí nghiệm thu (AC):**
    - [ ] Khởi tạo nhánh `main` nối tới `Website.git`, có `docker-compose.yml` chạy PostgreSQL 16 & Redis 7 khỏe mạnh.
    - [ ] Có `GLOSSARY.md`, `docs/adr/0001-hybrid-concurrency-control.md`, `docs/adr/0002-webhook-idempotency-and-late-payment.md`.
    - [ ] `@pickleslot/shared` build & pass 100% unit test cho `splitIntoThirtyMinBuckets` và `toVenueLocalParts` (`Asia/Ho_Chi_Minh`).

- **Issue #2 — `[DB/API] Khởi tạo NestJS, Prisma Schema, ràng buộc btree_gist/CHECK và Seed Data`** *(Map: Task 2)*
  - **Labels:** `infra`, `area:api`, `area:db`, `P0-critical` · **Phụ thuộc:** `#1` · **Nhánh:** `feat/issue-2-prisma-constraints`
  - **Tiêu chí nghiệm thu (AC):**
    - [ ] Bật `btree_gist`, có ràng buộc `bookings_no_overlapping_active_slots` (chặn `23P01`), `promotions_used_count_within_limit` (chặn `23514`), GiST index trên `court_blocks` và unique case-insensitive cho `promotions.code`.
    - [ ] Script `seed.ts` chạy lặp lại an toàn: 5 tài khoản demo, 3 cụm sân duyệt sẵn, 12 sân, bảng giá phủ kín 100%, 1 `AUTO_CAMPAIGN` (-15%) và 1 mã `PICKLE50` (`max_uses = 10`).
    - [ ] Integration test `db-constraints.integration.spec.ts` xanh 100%.

- **Issue #3 — `[Security] Xác thực Argon2, xoay vòng Refresh Token HttpOnly & RBAC 3 vai trò`** *(Map: Task 3)*
  - **Labels:** `feat`, `security`, `area:api`, `P0-critical` · **Phụ thuộc:** `#2` · **Nhánh:** `feat/issue-3-auth-rbac`
  - **Tiêu chí nghiệm thu (AC):**
    - [ ] Đăng ký công khai chỉ nhận `CUSTOMER` / `OWNER`, gửi `ADMIN` bị chặn `400`.
    - [ ] Refresh token xoay vòng và lưu dạng hash; dùng lại token cũ trả `401`.
    - [ ] Admin xem/khóa/mở tài khoản và nâng quyền `CUSTOMER -> OWNER`; e2e test `auth.e2e-spec.ts` xanh.

---

### Milestone 2: Quản Lý Cụm Sân, Bảng Giá UTC+7 & Đợt Sale / Voucher *(Mục tiêu: Tuần 2)*
> **Tiêu chí hoàn thành Milestone:** Chủ sân cấu hình xong cụm sân, sân lẻ, bảng giá phủ kín 100% theo giờ Việt Nam, lịch chặn không đè booking, và tạo được cả đợt Sale tự động lẫn mã Voucher giới hạn lượt.

- **Issue #4 — `[API] Cụm sân, Sân lẻ, Bảng giá UTC+7 phủ kín 100% & Lịch chặn (CourtBlock)`** *(Map: Task 4)*
  - **Labels:** `feat`, `area:api`, `P0-critical` · **Phụ thuộc:** `#3` · **Nhánh:** `feat/issue-4-venues-pricing`
  - **Tiêu chí nghiệm thu (AC):**
    - [ ] Tính giá chính xác qua ranh giới ngày UTC/UTC+7 và vắt ngang giờ thường–giờ vàng; rule theo sân ghi đè đúng từng bucket 30 phút.
    - [ ] Admin chỉ duyệt được cụm sân khi có >= 1 sân và bảng giá mặc định phủ kín 100% `WEEKDAY` & `WEEKEND`.
    - [ ] Chủ sân không thể sửa cụm sân/lịch chặn của chủ sân khác (`403`); khóa cụm sân/tắt sân giữ nguyên booking `CONFIRMED` và trả số đơn bị ảnh hưởng.

- **Issue #5 — `[API] Module Đợt Sale (AUTO_CAMPAIGN) & Voucher chống oversell (VOUCHER_CODE)`** *(Map: Task 5)*
  - **Labels:** `feat`, `area:api`, `area:concurrency`, `P0-critical` · **Phụ thuộc:** `#4` · **Nhánh:** `feat/issue-5-promotions`
  - **Tiêu chí nghiệm thu (AC):**
    - [ ] Admin tạo khuyến mãi toàn sàn; Chủ sân chỉ tạo được cho cụm sân của mình (`403` nếu trái quyền).
    - [ ] Endpoint preview trả đúng mức giảm (tối đa 1 ưu đãi/đơn, không cộng dồn).
    - [ ] `reservePromotionInTx` khóa `FOR UPDATE` chống oversell + kiểm tra `per_user_limit`; `releasePromotionInTx` gọi lặp nhiều lần vẫn chỉ hoàn lượt đúng 1 lần.

---

### Milestone 3: Lõi Concurrency 2 Lớp, Webhook HMAC, Tự Hủy & Thống Kê *(Mục tiêu: Tuần 3)*
> **Tiêu chí hoàn thành Milestone:** Toàn bộ "trái tim" backend hoàn tất — chứng minh 0% double-booking (kể cả khi bypass Redis), 0% oversell voucher, webhook ký HMAC chống trùng/thanh toán muộn và tự hủy quá hạn 2 tầng chạy xanh toàn bộ integration + e2e tests.

- **Issue #6 — `[Infra/API] Lưới lịch trống (Availability) & Adapter Redis Lua Lock, BullMQ, Socket.IO`** *(Map: Task 6)*
  - **Labels:** `feat`, `area:api`, `area:concurrency`, `P0-critical` · **Phụ thuộc:** `#4`, `#5` · **Nhánh:** `feat/issue-6-availability-adapters`
  - **Tiêu chí nghiệm thu (AC):**
    - [ ] `RedisSlotLockAdapter` khóa nhiều bucket bằng Lua script nguyên tử (all-or-nothing) và mở khóa có đối chiếu token.
    - [ ] `GET /api/venues/:slug/availability` gộp chính xác trạng thái sân và giá gốc gạch ngang + giá sale.
    - [ ] `SocketIoRealtimeGateway` chạy với Redis Pub/Sub adapter, phát sự kiện theo room `venue:{id}:date:{YYYY-MM-DD}`.

- **Issue #7 — `[Core] Booking Engine 2 lớp Concurrency, Hủy đơn & Tự hủy quá hạn 2 tầng`** *(Map: Task 7)*
  - **Labels:** `feat`, `area:api`, `area:concurrency`, `P0-critical` · **Phụ thuộc:** `#6` · **Nhánh:** `feat/issue-7-booking-engine`
  - **Tiêu chí nghiệm thu (AC):**
    - [ ] 20 request đồng thời vào 1 slot → đúng 1 `201`, 19 `409`; bypass Redis vẫn 100% an toàn nhờ PostgreSQL `btree_gist`.
    - [ ] 20 request đồng thời săn 5 mã voucher trên 20 slot khác nhau → đúng 5 thành công, 15 `PROMOTION_EXHAUSTED`.
    - [ ] BullMQ worker + Cron sweeper (khóa leader Redis) tự hủy đúng hạn và hoàn lượt khuyến mãi đúng 1 lần; hỗ trợ `Idempotency-Key` và đơn 0 VND xác nhận thẳng.

- **Issue #8 — `[Payments] Cổng thanh toán giả lập, Webhook ký HMAC & Đối soát thanh toán muộn`** *(Map: Task 8)*
  - **Labels:** `feat`, `security`, `area:api`, `P0-critical` · **Phụ thuộc:** `#7` · **Nhánh:** `feat/issue-8-payments-webhook`
  - **Tiêu chí nghiệm thu (AC):**
    - [ ] Xác thực HMAC-SHA256 trên `req.rawBody` bằng `timingSafeEqual` và chặn timestamp lệch > 300s (`401`).
    - [ ] 5 webhook trùng `providerEventId` bắn song song chỉ xử lý đúng 1 lần (`idempotent: true`).
    - [ ] Webhook `FAILED` hủy đơn nhả sân ngay; webhook `SUCCEEDED` đến sau khi `EXPIRED` giữ nguyên `EXPIRED`, ghi `LATE_PAYMENT_NEEDS_REFUND` để Admin đối soát hoàn tiền (Chủ sân xem read-only).

- **Issue #9 — `[API] Thống kê doanh thu, tỷ lệ lấp đầy & KPI toàn hệ thống (Analytics)`** *(Map: Task 9)*
  - **Labels:** `feat`, `area:api`, `P1-high` · **Phụ thuộc:** `#7`, `#8` · **Nhánh:** `feat/issue-9-analytics`
  - **Tiêu chí nghiệm thu (AC):**
    - [ ] `/api/owner/analytics` tính đúng doanh thu đơn `CONFIRMED`, tổng tiền giảm giá và tỷ lệ lấp đầy sân (chặn `403` nếu truy vấn cụm sân người khác).
    - [ ] `/api/admin/analytics` thống kê đúng GMV, số cụm sân chờ duyệt và số cảnh báo thanh toán muộn chưa hoàn tiền.

---

### Milestone 4: Giao Diện Mobile-First, Lịch Realtime & Dashboard Quản Trị *(Mục tiêu: Tuần 4–5)*
> **Tiêu chí hoàn thành Milestone:** Trải nghiệm đầy đủ cả 3 vai trò trên trình duyệt mobile (375px) lẫn desktop (1440px), chuẩn Design System PickleSlot (`ui-ux-pro-max`), cập nhật trạng thái lịch không cần F5 và demo thanh toán giả lập mượt mà.

- **Issue #10 — `[Web] Khởi tạo Next.js, hệ Design Tokens (ui-ux-pro-max) & luồng Auth`** *(Map: Task 10)*
  - **Labels:** `feat`, `area:web`, `P0-critical` · **Phụ thuộc:** `#3` · **Nhánh:** `feat/issue-10-web-foundation`
  - **Tiêu chí nghiệm thu (AC):**
    - [ ] Áp dụng đúng bảng màu sân Pickleball, font `Barlow Condensed` + `Barlow` (tiếng Việt), Phosphor Icons, Light/Dark mode đạt contrast >= 4.5:1.
    - [ ] `apiFetch` tự động refresh token khi gặp `401`; `/register` có thẻ chọn `CUSTOMER`/`OWNER`; `/login` có nút điền nhanh tài khoản demo.

- **Issue #11 — `[Web] Trang khám phá cụm sân, banner Sale & Lưới lịch Realtime trên Mobile`** *(Map: Task 11)*
  - **Labels:** `feat`, `area:web`, `P0-critical` · **Phụ thuộc:** `#6`, `#7`, `#10` · **Nhánh:** `feat/issue-11-mobile-calendar`
  - **Tiêu chí nghiệm thu (AC):**
    - [ ] Trang chủ hiển thị banner đợt Sale, lọc quận, badge `SALE` trên thẻ cụm sân.
    - [ ] Lịch mobile có thanh chọn 14 ngày, chuyển đổi xem theo sân / ma trận ngang, vùng chạm >= 44×44px, giá gốc gạch ngang + giá sale, ô nhập mã voucher preview ngay, cập nhật ô sân realtime qua Socket.IO và thông báo rõ khi bị tranh mất chỗ (`409`).

- **Issue #12 — `[Web] Trang thanh toán giả lập (đếm ngược + nút test webhook x3) & Lịch sử đặt sân`** *(Map: Task 12)*
  - **Labels:** `feat`, `area:web`, `P0-critical` · **Phụ thuộc:** `#8`, `#11` · **Nhánh:** `feat/issue-12-mock-pay-my-bookings`
  - **Tiêu chí nghiệm thu (AC):**
    - [ ] `/mock-pay/[paymentCode]` có đồng hồ đếm ngược chuẩn, 3 nút demo (`Thành công`, `Thất bại`, `Gửi trùng Webhook x3`) + công tắc demo thanh toán muộn khi hết hạn.
    - [ ] `/my-bookings` phân tab rõ ràng, cho quay lại thanh toán tiếp và hủy đơn đúng quy tắc 2 tiếng.

- **Issue #13 — `[Web] Dashboard Chủ sân (/owner/*) & Dashboard Admin (/admin/*)`** *(Map: Task 13)*
  - **Labels:** `feat`, `area:web`, `P1-high` · **Phụ thuộc:** `#4`, `#5`, `#8`, `#9`, `#10` · **Nhánh:** `feat/issue-13-owner-admin-dashboards`
  - **Tiêu chí nghiệm thu (AC):**
    - [ ] Chủ sân quản lý cụm sân/sân lẻ, chỉnh bảng giá có thanh báo phủ kín 100%, tạo `CourtBlock`, tạo đợt Sale/Voucher theo dõi tiến độ `used_count/max_uses`, hủy đơn kèm lý do và xem biểu đồ doanh thu.
    - [ ] Admin duyệt/tạm ngưng cụm sân (có checklist điều kiện), quản lý người dùng, tạo đợt Sale toàn sàn và xử lý hoàn tiền tại bàn đối soát thanh toán muộn.

---

### Milestone 5: Kiểm Chứng Tải Cao (`k6`) & Hồ Sơ Bảo Vệ Đồ Án / CV *(Mục tiêu: Tuần 6)*
> **Tiêu chí hoàn thành Milestone:** 100% test tự động xanh, 3 kịch bản `k6` chạy đạt ngưỡng 0 lỗi 5xx / 0% double-booking / 0% oversell và có `README.md` hoàn chỉnh sẵn sàng nộp đồ án & gắn vào CV.

- **Issue #14 — `[QA/Docs] Bộ 3 kịch bản load test k6 & README.md chuẩn bảo vệ đồ án / CV`** *(Map: Task 14)*
  - **Labels:** `testing`, `docs`, `area:load-test`, `P0-critical` · **Phụ thuộc:** `#11`, `#12`, `#13` · **Nhánh:** `test/issue-14-k6-and-readme`
  - **Tiêu chí nghiệm thu (AC):**
    - [ ] `booking-race.js` (100 VU → 1 slot): đúng 1 `201`, 99 `409`, 0 `5xx`.
    - [ ] `voucher-oversell.js` (100 VU → 10 mã trên 100 slot khác nhau): đúng 10 `201`, 90 `409`, 0 `5xx`.
    - [ ] `webhook-idempotency.js` (10 VU → 1 webhook): 10 `200`, đúng 1 lần xác nhận, 0 `5xx`.
    - [ ] `README.md` có sơ đồ Mermaid (kiến trúc + luồng concurrency), hướng dẫn chạy 1 lệnh, kịch bản bảo vệ với `BOOKING_HOLD_MINUTES_OVERRIDE=1` và bảng số liệu đo `k6` thực tế.

---

## Cấu Trúc Thư Mục Dự Án (File Structure)

- `package.json`, `pnpm-workspace.yaml`, `docker-compose.yml`, `.env.example`, `.gitignore`: Cấu hình gốc monorepo và dịch vụ PostgreSQL 16 + Redis 7 chạy local.
- `GLOSSARY.md`, `docs/adr/0001-hybrid-concurrency-control.md`, `docs/adr/0002-webhook-idempotency-and-late-payment.md`, `README.md`: Từ điển miền nghiệp vụ, bản ghi quyết định kiến trúc (ADR), tài liệu kiến trúc và kịch bản bảo vệ đồ án.
- `packages/shared/src/`: Các Zod schema, enum (`UserRole`, `VenueStatus`, `BookingStatus`, `PromotionType`, `PaymentStatus`), hàm chia khung 30 phút & định dạng VND dùng chung.
- `apps/api/prisma/`: `schema.prisma`, SQL migration chứa ràng buộc GiST & CHECK, `seed.ts`.
- `apps/api/src/common/`: `prisma.service.ts`, `redis.service.ts`, `http-exception.filter.ts`, `env.config.ts`.
- `apps/api/src/modules/auth/`: `auth.service.ts`, `auth.controller.ts`, `admin-users.controller.ts`, `jwt-auth.guard.ts`, `roles.guard.ts`, `current-user.decorator.ts`.
- `apps/api/src/modules/venues/`: `pricing-calculator.ts`, `venues.service.ts`, `public-venues.controller.ts`, `owner-venues.controller.ts`, `admin-venues.controller.ts`.
- `apps/api/src/modules/promotions/`: `discount-calculator.ts`, `promotions.service.ts`, `promotions.controller.ts`.
- `apps/api/src/modules/availability/`: `availability.service.ts`, `availability.controller.ts`.
- `apps/api/src/modules/bookings/`: `ports/slot-lock.port.ts`, `adapters/redis-slot-lock.adapter.ts`, `adapters/in-memory-slot-lock.adapter.ts`, `ports/expiration-scheduler.port.ts`, `adapters/bullmq-expiration.adapter.ts`, `booking-engine.service.ts`, `booking-expiration.worker.ts`, `booking-sweeper.cron.ts`, `bookings.controller.ts`.
- `apps/api/src/modules/realtime/`: `ports/realtime-broadcaster.port.ts`, `realtime.gateway.ts`, `adapters/socket-io-realtime.adapter.ts`.
- `apps/api/src/modules/payments/`: `hmac-signer.ts`, `payments-webhook.service.ts`, `mock-payments.controller.ts`, `webhooks.controller.ts`, `admin-reconciliation.controller.ts`.
- `apps/api/src/modules/analytics/`: `analytics.service.ts`, `analytics.controller.ts`.
- `apps/web/src/`: Các trang Next.js App Router (`/`, `/venues/[slug]`, `/mock-pay/[paymentCode]`, `/my-bookings`, `/login`, `/register`, `/owner/*`, `/admin/*`), design tokens (`globals.css`), API & Socket.IO client, component lịch và dashboard.
- `scripts/load-test/`: `booking-race.js`, `voucher-oversell.js`, `webhook-idempotency.js`.

---

### Task 1: Khởi tạo Monorepo, Docker Compose, Package Dùng Chung & Tài Liệu Miền Nghiệp Vụ

**Files:**
- Tạo mới: `package.json`, `pnpm-workspace.yaml`, `.gitignore`, `.env.example`, `docker-compose.yml`
- Tạo mới: `GLOSSARY.md`, `docs/adr/0001-hybrid-concurrency-control.md`, `docs/adr/0002-webhook-idempotency-and-late-payment.md`
- Tạo mới: `packages/shared/package.json`, `packages/shared/tsconfig.json`, `packages/shared/src/index.ts`, `packages/shared/src/enums.ts`, `packages/shared/src/time-buckets.ts`, `packages/shared/src/schemas.ts`
- Test: `packages/shared/src/time-buckets.spec.ts`

**Interfaces:**
- Sử dụng (Consumes): Không
- Cung cấp (Produces):
  - `@pickleslot/shared`: các enum `UserRole`, `VenueStatus`, `SurfaceType`, `DayType`, `BlockReason`, `BookingStatus`, `PaymentStatus`, `PromotionType`, `DiscountType`, `RedemptionStatus`
  - `splitIntoThirtyMinBuckets(startIso: string, endIso: string): number[]` (mảng mốc epoch giây của từng khung 30 phút; ném `RangeError` nếu không chia hết 30 phút, `< 60` phút hoặc `> 240` phút)
  - `toVenueLocalParts(date: Date, timezone: string): { dateStr: string; minutesFromMidnight: number; dayType: DayType }`
  - `formatVnd(amount: number): string`
  - Các Zod schema: `createBookingSchema`, `registerSchema`, `upsertPricingScheduleSchema`, `createPromotionSchema`

- [ ] **Step 1: Khởi tạo git repo, gắn remote và tạo cấu hình workspace + Docker Compose**
  Khởi tạo git trên nhánh `main`, thêm remote `origin` là `https://github.com/Huysadboy2610/Website.git`, tạo `pnpm-workspace.yaml` (`apps/*`, `packages/*`), `.gitignore`, `.env.example` (gồm `DATABASE_URL`, `REDIS_URL`, `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET`, `WEBHOOK_SECRET`, `BOOKING_HOLD_MINUTES_OVERRIDE`), và `docker-compose.yml` chạy `postgres:16-alpine` (cổng 5432) + `redis:7-alpine` (cổng 6379) có healthcheck.

- [ ] **Step 2: Viết `GLOSSARY.md` và 2 file ADR**
  Viết `GLOSSARY.md` đúng chuẩn `domain-modeling` (User, Venue, Court, PricingRule, CourtBlock, Booking, Promotion, PromotionRedemption, PaymentTransaction, WebhookEvent — chỉ định nghĩa khái niệm nghiệp vụ, không nhét chi tiết kỹ thuật). Viết gọn 2 ADR `0001-hybrid-concurrency-control.md` và `0002-webhook-idempotency-and-late-payment.md`.

- [ ] **Step 3: Viết test lỗi trước trong `packages/shared/src/time-buckets.spec.ts`**
```ts
import { splitIntoThirtyMinBuckets, toVenueLocalParts, DayType } from './time-buckets';

describe('time-buckets', () => {
  it('splits 18:00-19:30 UTC+7 into 3 sorted 30-min epoch buckets', () => {
    const buckets = splitIntoThirtyMinBuckets(
      '2026-12-06T18:00:00+07:00',
      '2026-12-06T19:30:00+07:00',
    );
    expect(buckets).toHaveLength(3);
    expect(buckets[1] - buckets[0]).toBe(1800);
    expect(buckets[2] - buckets[1]).toBe(1800);
  });

  it('rejects non-30-min aligned, <60m, and >240m ranges', () => {
    expect(() => splitIntoThirtyMinBuckets('2026-12-06T18:15:00+07:00', '2026-12-06T19:15:00+07:00')).toThrow(RangeError);
    expect(() => splitIntoThirtyMinBuckets('2026-12-06T18:00:00+07:00', '2026-12-06T18:30:00+07:00')).toThrow(RangeError);
    expect(() => splitIntoThirtyMinBuckets('2026-12-06T18:00:00+07:00', '2026-12-06T22:30:00+07:00')).toThrow(RangeError);
  });

  it('resolves Saturday 00:30 UTC+7 (Friday 17:30 UTC) as WEEKEND in Asia/Ho_Chi_Minh', () => {
    const parts = toVenueLocalParts(new Date('2026-12-04T17:30:00Z'), 'Asia/Ho_Chi_Minh');
    expect(parts).toEqual({ dateStr: '2026-12-05', minutesFromMidnight: 30, dayType: DayType.WEEKEND });
  });
});
```

- [ ] **Step 4: Chạy test shared để xác nhận fail**
  Chạy: `pnpm --filter @pickleslot/shared test`
  Kết quả kỳ vọng: FAIL (chưa có module `./time-buckets`).

- [ ] **Step 5: Cài đặt `packages/shared/src/{enums,time-buckets,schemas,index}.ts`**
  Dùng `Intl.DateTimeFormat` với tham số `timeZone` cho `toVenueLocalParts`; kiểm tra `start < end`, bội số 30 phút và `60 <= durationMinutes <= 240` trong `splitIntoThirtyMinBuckets`; định nghĩa các Zod schema bám sát ràng buộc thiết kế (`PERCENTAGE` từ `1..90`, `role` trong `registerSchema` chỉ cho `CUSTOMER | OWNER`).

- [ ] **Step 6: Chạy lại test và build để xác nhận pass**
  Chạy: `pnpm --filter @pickleslot/shared test` và `pnpm --filter @pickleslot/shared build`
  Kết quả kỳ vọng: PASS (3/3 test đạt, `tsc` build sạch không lỗi).

- [ ] **Step 7: Commit**
```bash
git add .gitignore .env.example docker-compose.yml package.json pnpm-workspace.yaml GLOSSARY.md docs/ packages/shared/
git commit -m "chore: bootstrap monorepo, shared contracts, docker compose and domain docs"
```

---

### Task 2: Nền Tảng NestJS API, Prisma Schema (`btree_gist` & Constraints) & Dữ Liệu Seed

**Files:**
- Tạo mới: `apps/api/package.json`, `apps/api/tsconfig.json`, `apps/api/nest-cli.json`, `apps/api/src/main.ts`, `apps/api/src/app.module.ts`
- Tạo mới: `apps/api/src/common/prisma.service.ts`, `apps/api/src/common/redis.service.ts`, `apps/api/src/common/env.config.ts`, `apps/api/src/common/http-exception.filter.ts`
- Tạo mới: `apps/api/prisma/schema.prisma`, `apps/api/prisma/migrations/0001_init_constraints/migration.sql`, `apps/api/prisma/seed.ts`
- Test: `apps/api/test/db-constraints.integration.spec.ts`

**Interfaces:**
- Sử dụng: các enum từ `@pickleslot/shared`
- Cung cấp:
  - `PrismaService` (kế thừa `PrismaClient`, có lifecycle hooks)
  - `RedisService` (`getClient(): Redis`, `duplicate(): Redis`)
  - Schema DB kèm ràng buộc `bookings_no_overlapping_active_slots` (`EXCLUDE USING gist`), `promotions_used_count_within_limit` (`CHECK`), GiST index trên `court_blocks.time_range`, unique constraint `webhook_events.provider_event_id`, và script seed chạy lặp lại an toàn (`admin@pickleslot.vn`, `owner1/2@pickleslot.vn`, `player1/2@pickleslot.vn`, 3 cụm sân đã duyệt, 12 sân, bảng giá phủ kín 100%, 1 đợt `AUTO_CAMPAIGN` đang chạy, 1 mã `VOUCHER_CODE` `PICKLE50` tối đa 10 lượt).

- [ ] **Step 1: Khởi tạo ứng dụng NestJS `apps/api` và chạy PostgreSQL/Redis qua Docker Compose**
  Cấu hình `NestFactory.create(AppModule, { rawBody: true })` (giữ nguyên buffer gốc để xác thực HMAC webhook), bật `helmet()`, CORS chặt chẽ, `@nestjs/throttler` dùng Redis, global prefix `/api` và endpoint `GET /api/health`. Chạy `docker compose up -d`.

- [ ] **Step 2: Viết `apps/api/prisma/schema.prisma` và migration SQL cho các ràng buộc lưu trữ**
  Khai báo đầy đủ các bảng ở Mục 6 của Spec (`users`, `refresh_tokens`, `venues`, `courts`, `pricing_rules`, `court_blocks`, `bookings`, `promotions`, `promotion_redemptions`, `payment_transactions`, `webhook_events`). Trong SQL migration thêm:
```sql
CREATE EXTENSION IF NOT EXISTS btree_gist;

ALTER TABLE bookings
  ADD COLUMN time_range TSTZRANGE
  GENERATED ALWAYS AS (tstzrange(start_time, end_time, '[)')) STORED;

ALTER TABLE bookings
  ADD CONSTRAINT bookings_no_overlapping_active_slots
  EXCLUDE USING gist (court_id WITH =, time_range WITH &&)
  WHERE (status IN ('PENDING_PAYMENT', 'CONFIRMED'));

ALTER TABLE court_blocks
  ADD COLUMN time_range TSTZRANGE
  GENERATED ALWAYS AS (tstzrange(start_time, end_time, '[)')) STORED;

CREATE INDEX court_blocks_court_time_gist_idx
  ON court_blocks USING gist (court_id, time_range);

ALTER TABLE promotions
  ADD CONSTRAINT promotions_used_count_within_limit
  CHECK (used_count >= 0 AND (max_uses IS NULL OR used_count <= max_uses));

CREATE UNIQUE INDEX promotions_code_upper_uidx
  ON promotions (UPPER(code)) WHERE code IS NOT NULL;

CREATE INDEX promotion_redemptions_active_user_idx
  ON promotion_redemptions (promotion_id, customer_id)
  WHERE status IN ('RESERVED', 'CONSUMED');
```

- [ ] **Step 3: Viết `apps/api/prisma/seed.ts` (idempotent upsert)**
  Seed 5 tài khoản demo (mật khẩu `Password123!` băm Argon2), 3 cụm sân đã duyệt (vd Thảo Điền Pickleball Club, Quận 7 Arena, Cầu Giấy Smash), 12 sân lẻ (`INDOOR`/`OUTDOOR`/`COVERED`), bảng giá `WEEKDAY`/`WEEKEND` phủ kín 100%, 1 chiến dịch `AUTO_CAMPAIGN` (`-15%`) và 1 mã `VOUCHER_CODE` (`PICKLE50`, giảm 20% tối đa 50.000đ, `max_uses = 10`, `per_user_limit = 1`).

- [ ] **Step 4: Viết integration test lỗi trước trong `apps/api/test/db-constraints.integration.spec.ts`**
```ts
describe('PostgreSQL storage invariants', () => {
  it('blocks overlapping PENDING_PAYMENT/CONFIRMED bookings with SQLSTATE 23P01', async () => {
    // Chèn booking 18:00-19:00 PENDING_PAYMENT -> thành công
    // Chèn booking 18:30-19:30 PENDING_PAYMENT cùng sân -> báo lỗi mã 23P01
    // Cập nhật booking đầu sang EXPIRED -> chèn lại 18:30-19:30 thành công
  });

  it('blocks promotions.used_count > max_uses via CHECK constraint', async () => {
    // Cập nhật used_count = max_uses + 1 -> báo lỗi vi phạm CHECK 23514
  });
});
```

- [ ] **Step 5: Chạy migration, seed và integration test để xác nhận pass**
  Chạy: `pnpm --filter @pickleslot/api prisma migrate deploy`, `pnpm --filter @pickleslot/api prisma db seed`, và `pnpm --filter @pickleslot/api test:int db-constraints`
  Kết quả kỳ vọng: PASS (2/2 test đạt, chạy seed 2 lần liên tiếp không lỗi).

- [ ] **Step 6: Commit**
```bash
git add apps/api/
git commit -m "feat(api): setup NestJS foundation, Prisma schema with btree_gist constraints and seed"
```

---

### Task 3: Module Xác Thực (Auth), Xoay Vòng Refresh Token & Phân Quyền RBAC

**Files:**
- Tạo mới: `apps/api/src/modules/auth/auth.module.ts`, `auth.service.ts`, `auth.controller.ts`, `admin-users.controller.ts`, `guards/jwt-auth.guard.ts`, `guards/roles.guard.ts`, `decorators/roles.decorator.ts`, `decorators/current-user.decorator.ts`
- Test: `apps/api/test/auth.e2e-spec.ts`

**Interfaces:**
- Sử dụng: `PrismaService`, `@pickleslot/shared` (`UserRole`, `registerSchema`)
- Cung cấp:
  - `JwtAuthGuard`, `RolesGuard`, `@Roles(...roles)`, `@CurrentUser(): AuthUser` (`{ id, email, role }`)
  - Endpoints: `POST /api/auth/register`, `POST /api/auth/login`, `POST /api/auth/refresh`, `POST /api/auth/logout`, `GET /api/auth/me`
  - Endpoints Admin: `GET /api/admin/users`, `PATCH /api/admin/users/:id` (`{ isActive?: boolean, role?: 'OWNER' }`)

- [ ] **Step 1: Viết e2e test lỗi trước trong `apps/api/test/auth.e2e-spec.ts`**
  Bao gồm các test:
  - `register` cho phép tạo `CUSTOMER` và `OWNER`, trả về access token + cookie refresh `HttpOnly`.
  - **[Trọng tâm Review #5]** `register` gửi `{ role: 'ADMIN' }` trả về `400 Bad Request` và không tạo tài khoản admin nào trong DB.
  - `refresh` xoay vòng refresh token (thu hồi token cũ; dùng lại token cũ trả về `401`).
  - `GET /api/admin/users` trả `403` với `CUSTOMER`/`OWNER` và `200` với `ADMIN`; `PATCH /api/admin/users/:id` khóa/mở `isActive` (tài khoản bị khóa không đăng nhập/refresh được) và nâng quyền `CUSTOMER -> OWNER`.

- [ ] **Step 2: Chạy e2e test để xác nhận fail**
  Chạy: `pnpm --filter @pickleslot/api test:e2e auth`
  Kết quả kỳ vọng: FAIL (chưa có route 404).

- [ ] **Step 3: Cài đặt `AuthService`, các controller, guard và decorator**
  Băm mật khẩu bằng `argon2.hash()`, băm refresh token bằng SHA-256 trước khi lưu vào bảng `refresh_tokens`, gắn cookie refresh (`HttpOnly`, `SameSite=Lax`, `Path=/api/auth`), chặn tuyệt đối vai trò `ADMIN` ở cả DTO/Zod lẫn tầng service.

- [ ] **Step 4: Chạy e2e test để xác nhận pass**
  Chạy: `pnpm --filter @pickleslot/api test:e2e auth`
  Kết quả kỳ vọng: PASS (toàn bộ test auth, xoay vòng token, RBAC & chặn leo thang quyền đều xanh).

- [ ] **Step 5: Commit**
```bash
git add apps/api/src/modules/auth apps/api/src/app.module.ts apps/api/test/auth.e2e-spec.ts
git commit -m "feat(auth): implement Argon2 auth, rotated refresh tokens and RBAC guards"
```

---

### Task 4: Module Cụm Sân, Sân Lẻ, Bảng Giá Theo Múi Giờ (Phủ Kín 100%) & Lịch Chặn

**Files:**
- Tạo mới: `apps/api/src/modules/venues/pricing-calculator.ts`, `venues.service.ts`, `public-venues.controller.ts`, `owner-venues.controller.ts`, `admin-venues.controller.ts`, `venues.module.ts`
- Test: `apps/api/src/modules/venues/pricing-calculator.spec.ts`, `apps/api/test/venues.e2e-spec.ts`

**Interfaces:**
- Sử dụng: `PrismaService`, `JwtAuthGuard`, `RolesGuard`, `@pickleslot/shared` (`toVenueLocalParts`, `DayType`)
- Cung cấp:
  - `calculateSlotPrice(input: { startTime: Date; endTime: Date; timezone: string; courtId: string; rules: PricingRuleRecord[] }): { subtotalVnd: number; breakdown: PriceBreakdownItem[] }`
  - `validateScheduleCoverage(openTime: string, closeTime: string, rules: TimeRangeRule[]): void` (ném `BadRequestException` nếu trùng khung hoặc hở khoảng trống)
  - Công khai: `GET /api/venues` (chỉ trả sân `APPROVED`, lọc theo từ khóa/quận), `GET /api/venues/:slug`
  - Chủ sân: `POST/PATCH /api/owner/venues`, `POST/PATCH /api/owner/venues/:id/courts`, `PUT /api/owner/venues/:id/pricing-rules`, `POST/DELETE /api/owner/courts/:courtId/blocks`
  - Admin: `GET /api/admin/venues`, `PATCH /api/admin/venues/:id/status`

- [ ] **Step 1: Viết unit test lỗi trước trong `pricing-calculator.spec.ts`**
  Bao gồm:
  - Tính giá vắt ngang giờ thường sang giờ vàng (16:30–18:00 tách thành 30 phút giờ thường + 60 phút giờ vàng).
  - Rule riêng của sân (`courtId != null`) chỉ ghi đè đúng các bucket 30 phút khớp giờ, các bucket còn lại tự fallback về rule mặc định cụm sân.
  - **[Trọng tâm Review #1]** Đặt khung `2026-12-05T00:30:00+07:00` đến `01:30:00+07:00` (Thứ 6 theo UTC, Thứ 7 theo UTC+7) phải áp dụng đúng giá `WEEKEND` theo múi giờ `Asia/Ho_Chi_Minh`.
  - `validateScheduleCoverage` từ chối các khung chồng lấn và từ chối bảng giá bị hở (vd mở cửa `06:00–22:00` nhưng thiếu đoạn `17:00–18:00`).

- [ ] **Step 2: Viết e2e test lỗi trước trong `apps/api/test/venues.e2e-spec.ts`**
  Bao gồm:
  - Admin không thể duyệt cụm sân `PENDING_APPROVAL` sang `APPROVED` nếu chưa có >= 1 sân đang hoạt động và bảng giá mặc định phủ kín 100% cho cả `WEEKDAY` + `WEEKEND` (trả `400 Bad Request`).
  - **[Trọng tâm Review #5]** `owner2` cố sửa cụm sân, sân lẻ, bảng giá hoặc tạo `CourtBlock` trên cụm sân của `owner1` bị chặn với `403 Forbidden`.
  - Tạo `CourtBlock` đè lên booking `PENDING_PAYMENT`/`CONFIRMED` đang tồn tại trả về `409 Conflict`.
  - Khóa cụm sân (`SUSPENDED`) hoặc tắt sân (`isActive = false`) thành công ngay cả khi đang có booking `CONFIRMED`, trả về `{ affectedActiveBookingsCount: N }` và không tự hủy các đơn đó.

- [ ] **Step 3: Chạy unit & e2e test để xác nhận fail**
  Chạy: `pnpm --filter @pickleslot/api test pricing-calculator` và `pnpm --filter @pickleslot/api test:e2e venues`
  Kết quả kỳ vọng: FAIL.

- [ ] **Step 4: Cài đặt `PricingCalculator`, `VenuesService` và các controller Public/Owner/Admin**
  Thay thế trọn lịch ngày trong transaction cho `PUT /api/owner/venues/:id/pricing-rules` theo phạm vi `(venueId, courtId, dayType)` và bắt buộc chạy `validateScheduleCoverage` khi `courtId === null`.

- [ ] **Step 5: Chạy lại unit & e2e test để xác nhận pass**
  Chạy: `pnpm --filter @pickleslot/api test pricing-calculator` và `pnpm --filter @pickleslot/api test:e2e venues`
  Kết quả kỳ vọng: PASS.

- [ ] **Step 6: Commit**
```bash
git add apps/api/src/modules/venues apps/api/src/app.module.ts apps/api/test/venues.e2e-spec.ts
git commit -m "feat(venues): implement venue/court management, timezone pricing calculator and court blocks"
```

---

### Task 5: Module Đợt Sale & Voucher (`AUTO_CAMPAIGN` & `VOUCHER_CODE`)

**Files:**
- Tạo mới: `apps/api/src/modules/promotions/discount-calculator.ts`, `promotions.service.ts`, `promotions.controller.ts`, `promotions.module.ts`
- Test: `apps/api/src/modules/promotions/discount-calculator.spec.ts`, `apps/api/test/promotions.e2e-spec.ts`

**Interfaces:**
- Sử dụng: `PrismaService`, `JwtAuthGuard`, `RolesGuard`
- Cung cấp:
  - `computeDiscountVnd(subtotalVnd: number, promo: DiscountRule): number`
  - `PromotionsService.reservePromotionInTx(tx, params: { venueId: string; customerId: string; subtotalVnd: number; voucherCode?: string; now: Date }): Promise<ReservedPromotion | null>`
  - `PromotionsService.releasePromotionInTx(tx, bookingId: string): Promise<boolean>`
  - `PromotionsService.consumePromotionInTx(tx, bookingId: string): Promise<void>`
  - Endpoints: `GET /api/promotions/active`, `POST /api/promotions/preview`, CRUD Admin `/api/admin/promotions`, CRUD Chủ sân `/api/owner/promotions`

- [ ] **Step 1: Viết unit & e2e test lỗi trước**
  - `discount-calculator.spec.ts`: tính giảm `PERCENTAGE` có trần `maxDiscountVnd`; `FIXED_VND` không vượt quá `subtotalVnd`; quy tắc chọn `AUTO_CAMPAIGN` tốt nhất (giảm lớn nhất → ưu tiên của cụm sân → mới nhất).
  - `promotions.e2e-spec.ts`:
    - `ADMIN` tạo khuyến mãi toàn sàn (`venueId = null`); `OWNER` chỉ tạo được cho cụm sân thuộc sở hữu mình (**[Trọng tâm Review #5]** gửi cụm sân của người khác hoặc `venueId = null` trả về `403`).
    - Tạo mã voucher trùng không phân biệt hoa/thường (`pickle50` vs `PICKLE50`) trả `409`.
    - `POST /api/promotions/preview` trả đúng mức giảm cho mã hợp lệ hoặc `AUTO_CAMPAIGN` tốt nhất, và báo lỗi rõ mã khi voucher sai/hết hạn/chưa đủ đơn tối thiểu.
    - Gọi `releasePromotionInTx` 2 lần cho cùng 1 `bookingId` chỉ giảm `used_count` đúng 1 lần.

- [ ] **Step 2: Chạy test để xác nhận fail**
  Chạy: `pnpm --filter @pickleslot/api test discount-calculator` và `pnpm --filter @pickleslot/api test:e2e promotions`
  Kết quả kỳ vọng: FAIL.

- [ ] **Step 3: Cài đặt `DiscountCalculator`, `PromotionsService` & `PromotionsController`**
  Trong `reservePromotionInTx(tx, ...)`:
  - Nếu có `voucherCode`: khóa hàng bằng `SELECT ... FROM promotions WHERE UPPER(code) = UPPER($1) FOR UPDATE`, kiểm tra đang hoạt động, còn hạn, đúng phạm vi cụm sân, đủ `min_booking_amount_vnd`, `used_count < max_uses` và số lượt `RESERVED`/`CONSUMED` của `customer_id` nhỏ hơn `per_user_limit`; tăng `used_count` hoặc ném `ConflictException` (`PROMOTION_EXHAUSTED` / `PROMOTION_USER_LIMIT_REACHED`) / `BadRequestException` (`PROMOTION_INVALID`).
  - Nếu không có `voucherCode`: tìm `AUTO_CAMPAIGN` phù hợp có mức giảm cao nhất, khóa `FOR UPDATE`; nếu vừa hết lượt ngay lúc khóa thì trả `null` (không chặn khách đặt ở giá thường).
  - Trong `releasePromotionInTx(tx, bookingId)`: chạy truy vấn nguyên tử `UPDATE promotion_redemptions SET status = 'RELEASED', released_at = NOW() WHERE booking_id = $1 AND status IN ('RESERVED', 'CONSUMED') RETURNING promotion_id`; chỉ giảm `promotions.used_count` khi có dòng trả về.

- [ ] **Step 4: Chạy lại test để xác nhận pass**
  Chạy: `pnpm --filter @pickleslot/api test discount-calculator` và `pnpm --filter @pickleslot/api test:e2e promotions`
  Kết quả kỳ vọng: PASS.

- [ ] **Step 5: Commit**
```bash
git add apps/api/src/modules/promotions apps/api/src/app.module.ts apps/api/test/promotions.e2e-spec.ts
git commit -m "feat(promotions): implement auto-sale campaigns, vouchers and atomic quota reserve/release"
```

---

### Task 6: Lưới Lịch Trống (Availability) & Các Adapter Concurrency / Realtime

**Files:**
- Tạo mới: `apps/api/src/modules/bookings/ports/slot-lock.port.ts`, `adapters/redis-slot-lock.adapter.ts`, `adapters/in-memory-slot-lock.adapter.ts`
- Tạo mới: `apps/api/src/modules/bookings/ports/expiration-scheduler.port.ts`, `adapters/bullmq-expiration.adapter.ts`, `adapters/noop-expiration.adapter.ts`
- Tạo mới: `apps/api/src/modules/realtime/ports/realtime-broadcaster.port.ts`, `realtime.gateway.ts`, `adapters/socket-io-realtime.adapter.ts`, `adapters/in-memory-realtime.adapter.ts`, `realtime.module.ts`
- Tạo mới: `apps/api/src/modules/availability/availability.service.ts`, `availability.controller.ts`, `availability.module.ts`
- Test: `apps/api/test/redis-slot-lock.integration.spec.ts`, `apps/api/test/availability.e2e-spec.ts`

**Interfaces:**
- Sử dụng: `RedisService`, `PrismaService`, `PricingCalculator`, `DiscountCalculator`
- Cung cấp:
  - `SlotLockPort` (`acquire(courtId: string, buckets: number[], ttlMs: number): Promise<LockHandle | null>`, `release(handle: LockHandle): Promise<void>`)
  - `ExpirationSchedulerPort` (`scheduleExpiration(bookingId: string, expiresAt: Date): Promise<void>`, `cancelExpiration(bookingId: string): Promise<void>`)
  - `RealtimeBroadcasterPort` (`broadcastCourtSlotUpdated(event: CourtSlotUpdatedEvent): void`)
  - `GET /api/venues/:slug/availability?date=YYYY-MM-DD` trả về các ô 30 phút theo từng sân kèm `status` (`AVAILABLE | HELD | BOOKED | BLOCKED | PAST`), `originalPriceVnd`, `discountedPriceVnd`, `activeCampaignName`.

- [ ] **Step 1: Viết integration test lỗi trước trong `redis-slot-lock.integration.spec.ts`**
  - **[Trọng tâm Review #2]** Gọi đồng thời `acquire` cho hai khoảng giao nhau (`[100, 101, 102]` và `[102, 103, 104]`): chỉ đúng 1 bên lấy được khóa và bên thua KHÔNG làm khóa dở dang các key `103`/`104` (Lua script all-or-nothing).
  - Gọi `release` với token cũ/sai tuyệt đối không xóa nhầm khóa của request mới (Lua script compare-and-delete).

- [ ] **Step 2: Viết e2e test lỗi trước trong `availability.e2e-spec.ts`**
  - Trả đúng danh sách ô 30 phút trong `[open_time, close_time)` theo `Asia/Ho_Chi_Minh`, gắn đúng nhãn `HELD` (`PENDING_PAYMENT`), `BOOKED` (`CONFIRMED`), `BLOCKED` (`CourtBlock`), `AVAILABLE` (`EXPIRED`/`CANCELLED`), và tính đúng giá gốc gạch ngang + giá giảm khi đang có `AUTO_CAMPAIGN`.

- [ ] **Step 3: Chạy test để xác nhận fail**
  Chạy: `pnpm --filter @pickleslot/api test:int redis-slot-lock` và `pnpm --filter @pickleslot/api test:e2e availability`
  Kết quả kỳ vọng: FAIL.

- [ ] **Step 4: Cài đặt `RedisSlotLockAdapter` (Lua), `BullMqExpirationAdapter`, `SocketIoRealtimeGateway` & `AvailabilityService`**
  Lua script khóa nguyên tử nhiều bucket:
```lua
for i = 1, #KEYS do
  if redis.call('EXISTS', KEYS[i]) == 1 then return 0 end
end
for i = 1, #KEYS do
  redis.call('SET', KEYS[i], ARGV[1], 'PX', ARGV[2])
end
return 1
```
  Lua script mở khóa chỉ xóa key khi `redis.call('GET', KEYS[i]) == ARGV[1]`. Cấu hình Socket.IO Gateway dùng `@socket.io/redis-adapter` và sự kiện `venue:join` đưa client vào room `venue:{venueId}:date:{YYYY-MM-DD}`.

- [ ] **Step 5: Chạy lại test để xác nhận pass**
  Chạy: `pnpm --filter @pickleslot/api test:int redis-slot-lock` và `pnpm --filter @pickleslot/api test:e2e availability`
  Kết quả kỳ vọng: PASS.

- [ ] **Step 6: Commit**
```bash
git add apps/api/src/modules/bookings/ports apps/api/src/modules/bookings/adapters apps/api/src/modules/realtime apps/api/src/modules/availability apps/api/src/app.module.ts apps/api/test/
git commit -m "feat(infra): add Redis Lua lock, BullMQ scheduler, Socket.IO gateway and availability grid"
```

---

### Task 7: Lõi Booking Engine (Concurrency 2 Lớp, Hủy Đơn & Tự Hủy Quá Hạn 2 Tầng)

**Files:**
- Tạo mới: `apps/api/src/modules/bookings/booking-engine.service.ts`, `booking-expiration.worker.ts`, `booking-sweeper.cron.ts`, `bookings.controller.ts`, `bookings.module.ts`
- Test: `apps/api/test/booking-concurrency.integration.spec.ts`, `apps/api/test/bookings.e2e-spec.ts`

**Interfaces:**
- Sử dụng: `PrismaService`, `SlotLockPort`, `ExpirationSchedulerPort`, `RealtimeBroadcasterPort`, `PromotionsService`, `PricingCalculator`, `@pickleslot/shared` (`splitIntoThirtyMinBuckets`)
- Cung cấp:
  - `BookingEngineService`:
    - `holdSlot(input: HoldSlotInput): Promise<BookingWithPayment>`
    - `cancelBooking(bookingId: string, actor: AuthUser, reason?: string): Promise<BookingRecord>`
    - `expireBooking(bookingId: string): Promise<boolean>`
    - `sweepExpiredBookings(batchSize?: number): Promise<number>`
  - Endpoints: `POST /api/bookings` (hỗ trợ header `Idempotency-Key`), `GET /api/bookings/me`, `GET /api/bookings/:id`, `POST /api/bookings/:id/cancel`, `GET /api/owner/bookings`, `GET /api/admin/bookings`

- [ ] **Step 1: Viết integration test concurrency lỗi trước trong `booking-concurrency.integration.spec.ts`**
  Bao gồm 5 bài chứng minh bắt buộc:
  - **Test A (Đua 2 lớp):** 20 lời gọi `holdSlot()` đồng thời vào cùng `(courtId, startTime, endTime)` → đúng **1** đơn thành công (`PENDING_PAYMENT`), **19** đơn ném `409 Conflict`, DB chỉ có **1** dòng active, toàn bộ Redis lock được dọn sạch sau đó.
  - **Test B (Chứng minh tầng phòng thủ DB — Bypass Redis):** Thay `SlotLockPort` bằng fake luôn cho qua (mô phỏng Redis lỗi/restart), bắn 10 lời gọi `holdSlot()` đồng thời vào các khung đè nhau → PostgreSQL `btree_gist` (`23P01`) vẫn chặn tuyệt đối: **1** thành công, **9** báo `409 SLOT_ALREADY_TAKEN`.
  - **Test C (Săn Sale Chống Oversell):** 20 lời gọi `holdSlot()` đồng thời vào **20 khung giờ khác nhau** dùng chung 1 `VOUCHER_CODE` (`max_uses = 5`, `per_user_limit = 5`) → đúng **5** thành công, **15** báo `409 PROMOTION_EXHAUSTED`, `promotions.used_count === 5`.
  - **Test D (Tự hủy quá hạn & Hoàn lượt Idempotent):** Chạy đồng thời `expireBooking()` và `sweepExpiredBookings()` cho một đơn đã quá `expires_at` → đơn sang `EXPIRED`, `payment_transactions` sang `FAILED`, `used_count` voucher giảm đúng 1 lần, khung giờ đặt lại được ngay, phát sự kiện Socket.IO `EXPIRED` đúng 1 lần.
  - **Test E (Đơn 0 VND xác nhận thẳng):** Áp mã `FIXED_VND >= subtotalVnd` chuyển thẳng sang `CONFIRMED`, `promotion_redemptions = CONSUMED`, không cần tạo giao dịch chờ thanh toán.

- [ ] **Step 2: Viết e2e test lỗi trước trong `bookings.e2e-spec.ts`**
  - Gửi lặp `POST /api/bookings` cùng `Idempotency-Key` từ cùng khách trả về đúng booking cũ (không tạo đúp).
  - Khách hủy `PENDING_PAYMENT` tự do; khách hủy `CONFIRMED` trước giờ chơi `< 2` tiếng trả `400`, `>= 2` tiếng thành công (`CANCELLED` + `REFUNDED` + hoàn lượt khuyến mãi).
  - **[Trọng tâm Review #5]** Khách hủy đơn của khách khác trả `403`; Chủ sân hủy đơn `CONFIRMED` trên sân mình `< 2` tiếng kèm `cancelReason` thành công (thiếu `cancelReason` trả `400`), hủy đơn sân của chủ sân khác trả `403`.

- [ ] **Step 3: Chạy test để xác nhận fail**
  Chạy: `pnpm --filter @pickleslot/api test:int booking-concurrency` và `pnpm --filter @pickleslot/api test:e2e bookings`
  Kết quả kỳ vọng: FAIL.

- [ ] **Step 4: Cài đặt `BookingEngineService`, `BookingExpirationWorker`, `BookingSweeperCron` và `BookingsController`**
  Tuân thủ nghiêm ngặt thứ tự: không bao giờ giữ DB transaction mở khi đang chờ Redis lock hay đẩy job BullMQ; luôn giải phóng Redis lock trong `finally`; đẩy BullMQ delayed job và phát Socket.IO ngay sau khi DB commit; bọc `@Cron('*/1 * * * *')` bằng khóa leader Redis `SET lock:cron:booking-sweeper <id> NX EX 50`.

- [ ] **Step 5: Chạy lại test để xác nhận pass**
  Chạy: `pnpm --filter @pickleslot/api test:int booking-concurrency` và `pnpm --filter @pickleslot/api test:e2e bookings`
  Kết quả kỳ vọng: PASS (toàn bộ 5 bài test concurrency + e2e hủy/phân quyền đều xanh).

- [ ] **Step 6: Commit**
```bash
git add apps/api/src/modules/bookings apps/api/src/app.module.ts apps/api/test/
git commit -m "feat(bookings): implement two-layer concurrency engine, cancellation and dual auto-expiration"
```

---

### Task 8: Cổng Thanh Toán Giả Lập, Webhook Ký HMAC & Đối Soát Thanh Toán Muộn

**Files:**
- Tạo mới: `apps/api/src/modules/payments/hmac-signer.ts`, `payments-webhook.service.ts`, `mock-payments.controller.ts`, `webhooks.controller.ts`, `admin-reconciliation.controller.ts`, `payments.module.ts`
- Test: `apps/api/test/payments-webhook.e2e-spec.ts`

**Interfaces:**
- Sử dụng: `PrismaService`, `PromotionsService`, `ExpirationSchedulerPort`, `RealtimeBroadcasterPort`, `BookingEngineService`
- Cung cấp:
  - `signWebhookPayload(rawBody: string, secret: string): string` & `verifyWebhookSignature(rawBody: Buffer, signature: string, timestampSec: number, secret: string, nowSec?: number): boolean`
  - Endpoints:
    - `GET /api/mock-payments/:paymentCode` (thông tin thanh toán + mốc đếm ngược)
    - `POST /api/mock-payments/:paymentCode/simulate` (`{ outcome: 'SUCCEEDED' | 'FAILED' | 'DUPLICATE_X3' }`)
    - `POST /api/webhooks/mock-payment` (header `X-Webhook-Signature: sha256=<hex>`, `X-Webhook-Timestamp`)
    - `GET /api/admin/reconciliation`, `POST /api/admin/reconciliation/:txId/refund` (chỉ `ADMIN`)
    - `GET /api/owner/late-payment-alerts` (`OWNER` xem read-only cảnh báo thuộc cụm sân của mình)

- [ ] **Step 1: Viết e2e test lỗi trước trong `apps/api/test/payments-webhook.e2e-spec.ts`**
  Bao gồm:
  - **[Trọng tâm Review #4]** Payload bị sửa, chữ ký HMAC sai hoặc `X-Webhook-Timestamp` quá 300 giây trả `401 Unauthorized`.
  - Webhook `SUCCEEDED` hợp lệ chuyển `PENDING_PAYMENT -> CONFIRMED`, `payment_transactions -> SUCCEEDED`, `promotion_redemptions -> CONSUMED`, hủy job BullMQ, phát Socket.IO `CONFIRMED`.
  - **Đua Idempotency:** 5 request ký hợp lệ gửi đồng thời cùng 1 `providerEventId` đều trả `200 OK`, chỉ có 1 dòng trong `webhook_events`, các bản lặp trả `{ idempotent: true }`.
  - Webhook `FAILED` hợp lệ chuyển ngay `PENDING_PAYMENT -> CANCELLED` (`cancel_reason = 'PAYMENT_FAILED'`), `payment_transactions -> FAILED`, hoàn lượt voucher, phát Socket.IO `CANCELLED`.
  - **[Trọng tâm Review #3]** Webhook `SUCCEEDED` đến muộn sau khi đơn đã `EXPIRED` giữ nguyên `EXPIRED` (không bao giờ trùng lịch!), đặt `payment_transactions.status = 'LATE_PAYMENT_NEEDS_REFUND'`, KHÔNG trừ thêm lượt voucher; webhook `FAILED` đến trễ sau khi đơn đã `CONFIRMED` được ghi log `IGNORED_TERMINAL_STATE` và giữ nguyên `CONFIRMED`.
  - Admin bấm hoàn tiền chuyển `LATE_PAYMENT_NEEDS_REFUND -> REFUNDED` (`200`); `OWNER` gọi endpoint hoàn tiền bị chặn `403`, nhưng đọc được danh sách cảnh báo sân mình qua `GET /api/owner/late-payment-alerts`.

- [ ] **Step 2: Chạy e2e test để xác nhận fail**
  Chạy: `pnpm --filter @pickleslot/api test:e2e payments-webhook`
  Kết quả kỳ vọng: FAIL.

- [ ] **Step 3: Cài đặt `HmacSigner`, `PaymentsWebhookService` & các controller**
  Xác thực HMAC trực tiếp trên `req.rawBody` bằng `crypto.timingSafeEqual`; khóa dòng `bookings` bằng `SELECT ... FOR UPDATE` trong Prisma `$transaction`; hỗ trợ chế độ `DUPLICATE_X3` ở `MockPaymentsController` bắn song song 3 webhook giống hệt nhau (cùng `eventId`) và trả cả 3 kết quả về UI để demo.

- [ ] **Step 4: Chạy lại e2e test để xác nhận pass**
  Chạy: `pnpm --filter @pickleslot/api test:e2e payments-webhook`
  Kết quả kỳ vọng: PASS.

- [ ] **Step 5: Commit**
```bash
git add apps/api/src/modules/payments apps/api/src/app.module.ts apps/api/test/payments-webhook.e2e-spec.ts
git commit -m "feat(payments): implement HMAC mock payment webhooks, idempotency and late-payment reconciliation"
```

---

### Task 9: Module Thống Kê Doanh Thu & Tỷ Lệ Lấp Đầy (Analytics)

**Files:**
- Tạo mới: `apps/api/src/modules/analytics/analytics.service.ts`, `analytics.controller.ts`, `analytics.module.ts`
- Test: `apps/api/test/analytics.e2e-spec.ts`

**Interfaces:**
- Sử dụng: `PrismaService`, `JwtAuthGuard`, `RolesGuard`
- Cung cấp:
  - `GET /api/owner/analytics?from=YYYY-MM-DD&to=YYYY-MM-DD&venueId=<tùy chọn>` → `{ totalRevenueVnd, totalDiscountVnd, confirmedCount, cancelledCount, expiredCount, utilizationPercent, dailyRevenue: Array<{ date, revenueVnd, bookingsCount }> }`
  - `GET /api/admin/analytics?from=YYYY-MM-DD&to=YYYY-MM-DD` → `{ platformGmvVnd, totalVenues, pendingVenuesCount, totalUsers, unresolvedLatePaymentsCount, topVenues }`

- [ ] **Step 1: Viết e2e test lỗi trước trong `apps/api/test/analytics.e2e-spec.ts`**
  Kiểm tra thống kê Chủ sân chỉ tổng hợp doanh thu các cụm sân của mình (trả `403` nếu truyền `venueId` của chủ sân khác), chỉ cộng doanh thu các đơn `CONFIRMED`, và thống kê Admin phản ánh đúng số cụm sân chờ duyệt cũng như số giao dịch `LATE_PAYMENT_NEEDS_REFUND` chưa xử lý.

- [ ] **Step 2: Chạy test để xác nhận fail**
  Chạy: `pnpm --filter @pickleslot/api test:e2e analytics`
  Kết quả kỳ vọng: FAIL.

- [ ] **Step 3: Cài đặt `AnalyticsService` và `AnalyticsController`**
  Tính tỷ lệ lấp đầy bằng `(confirmedBookedMinutes / totalActiveCourtOperatingMinutes) * 100` giới hạn trong `0..100`.

- [ ] **Step 4: Chạy lại test để xác nhận pass**
  Chạy: `pnpm --filter @pickleslot/api test:e2e analytics`
  Kết quả kỳ vọng: PASS.

- [ ] **Step 5: Commit**
```bash
git add apps/api/src/modules/analytics apps/api/src/app.module.ts apps/api/test/analytics.e2e-spec.ts
git commit -m "feat(analytics): add owner and admin revenue/utilization analytics endpoints"
```

---

### Task 10: Nền Tảng Frontend Next.js, Design Tokens (`ui-ux-pro-max`) & Trang Đăng Nhập/Đăng Ký

**Files:**
- Tạo mới: `apps/web/package.json`, `apps/web/next.config.ts`, `apps/web/tailwind.config.ts`, `apps/web/src/app/layout.tsx`, `apps/web/src/app/globals.css`
- Tạo mới: `apps/web/src/lib/api-client.ts`, `apps/web/src/lib/socket-client.ts`, `apps/web/src/lib/auth-context.tsx`
- Tạo mới: `apps/web/src/components/layout/app-shell.tsx`, `apps/web/src/components/ui/*` (Button, Card, Badge, Input, Dialog, Toast)
- Tạo mới: `apps/web/src/app/login/page.tsx`, `apps/web/src/app/register/page.tsx`
- Test: `apps/web/src/lib/api-client.spec.ts`

**Interfaces:**
- Sử dụng: `@pickleslot/shared`, NestJS Auth API (`/api/auth/*`)
- Cung cấp:
  - `apiFetch<T>(path, options)` tự động gọi `/api/auth/refresh` thử lại 1 lần khi gặp `401` và hỗ trợ gắn header `Idempotency-Key`
  - Hook `useAuth()` (`user`, `login`, `register`, `logout`, `isLoading`)
  - Khung giao diện `AppShell` responsive (header trên desktop + thanh bottom nav dính đáy trên mobile 375px có safe-area padding, công tắc Light/Dark mode, chỉ dùng Phosphor Icons)

- [ ] **Step 1: Khởi tạo Next.js 15 App Router trong `apps/web` kèm Tailwind, TanStack Query, `@phosphor-icons/react`, `socket.io-client`**
  Tải font `Barlow Condensed` và `Barlow` qua `next/font/google` (`subsets: ['latin', 'vietnamese']`). Khai báo đầy đủ CSS variables trong `globals.css` cho Light mode (`#F0F9FF` nền, `#FFFFFF` card, `#0F172A` chữ, `#0284C7` primary, `#059669` trống/CTA, `#D97706` giữ chỗ, `#64748B` đã đặt, `#DC2626` lỗi) và Dark mode đảm bảo độ tương phản >= 4.5:1.

- [ ] **Step 2: Viết unit test lỗi trước trong `apps/web/src/lib/api-client.spec.ts`**
  Kiểm chứng `apiFetch` gắn `Authorization: Bearer <token>`, tự động gọi `/api/auth/refresh` và gửi lại request đúng 1 lần khi nhận `401`, và trả ra đúng mã lỗi nghiệp vụ (`SLOT_ALREADY_TAKEN`, `PROMOTION_EXHAUSTED`).

- [ ] **Step 3: Cài đặt `api-client.ts`, `socket-client.ts`, `auth-context.tsx`, `AppShell`, `/login` và `/register`**
  Trên `/register`, hiển thị 2 thẻ chọn vai trò rõ ràng *"Người chơi đặt sân"* (`CUSTOMER`) và *"Chủ cụm sân"* (`OWNER`) — tuyệt đối không có `ADMIN`. Trên `/login`, thêm nút điền nhanh tài khoản demo (Admin / Chủ sân / Khách) để thao tác nhanh lúc bảo vệ.

- [ ] **Step 4: Chạy test và kiểm tra production build**
  Chạy: `pnpm --filter @pickleslot/web test` và `pnpm --filter @pickleslot/web build`
  Kết quả kỳ vọng: PASS (không có lỗi TypeScript hay build Next.js).

- [ ] **Step 5: Commit**
```bash
git add apps/web/
git commit -m "feat(web): scaffold Next.js frontend with PickleSlot design tokens and auth flow"
```

---

### Task 11: Trang Khám Phá Cụm Sân & Lưới Lịch Đặt Sân Realtime Mobile-First

**Files:**
- Tạo mới: `apps/web/src/app/page.tsx`, `apps/web/src/app/venues/[slug]/page.tsx`
- Tạo mới: `apps/web/src/components/booking/date-strip.tsx`, `court-calendar-grid.tsx`, `sticky-booking-bar.tsx`, `voucher-input.tsx`, `slot-selection.ts`
- Test: `apps/web/src/components/booking/slot-selection.spec.ts`

**Interfaces:**
- Sử dụng: `apiFetch`, `getSocket()`, `GET /api/venues`, `GET /api/venues/:slug/availability`, `POST /api/promotions/preview`, `POST /api/bookings`
- Cung cấp:
  - Hàm thuần `toggleSlotSelection(current, tappedCell, allCourtCells)` hỗ trợ chọn dải ô liên tiếp (tối thiểu 60 phút / 2 ô, tối đa 240 phút / 8 ô, không cho kéo ngang qua ô `BOOKED`/`HELD`/`BLOCKED`)
  - Lưới lịch mobile-first cập nhật trạng thái realtime qua Socket.IO (`court.slot.updated`) và xử lý mượt khi gặp `409 Conflict`

- [ ] **Step 1: Viết unit test lỗi trước trong `slot-selection.spec.ts`**
  Kiểm chứng chạm ô đầu rồi ô cuối sẽ chọn toàn bộ dải liên tiếp trống, từ chối dải vắt ngang ô `BOOKED`/`HELD`, ép đúng giới hạn 60–240 phút, và tự bỏ chọn nếu sự kiện Socket.IO báo một ô trong dải vừa bị người khác giữ/đặt.

- [ ] **Step 2: Chạy unit test để xác nhận fail**
  Chạy: `pnpm --filter @pickleslot/web test slot-selection`
  Kết quả kỳ vọng: FAIL.

- [ ] **Step 3: Cài đặt Trang chủ, Trang chi tiết cụm sân, Lưới lịch, Ô nhập Voucher & Thanh Sticky Booking**
  - Trang chủ (`/`): Dải banner **"Đang có đợt Sale"** (`GET /api/promotions/active`), ô tìm kiếm + lọc theo quận, thẻ cụm sân có badge `SALE` và giá khởi điểm.
  - Lịch đặt sân (`/venues/[slug]`): Thanh chọn 14 ngày vuốt ngang (`date-strip.tsx`); nút chuyển đổi chế độ xem trên mobile giữa **Theo từng sân** (các ô chạm lớn >= 48×48px) và **Lưới tổng quan** (cột giờ cố định bên trái + cuộn ngang các sân); chú giải kèm cả màu lẫn icon; giá gốc gạch ngang + giá sale màu xanh khi có `AUTO_CAMPAIGN`; kết nối Socket.IO room `venue:{id}:date:{YYYY-MM-DD}` đổi màu + hiệu ứng nháy nhẹ khi có cập nhật (tôn trọng `prefers-reduced-motion`); thanh sticky dưới đáy hiển thị giá chi tiết, ô nhập voucher + nút "Áp dụng" preview ngay, và nút **"Giữ chỗ ngay"** tự sinh `Idempotency-Key` chuyển sang `/mock-pay/[paymentCode]` (hoặc `/my-bookings` nếu đơn 0 VND được xác nhận thẳng).

- [ ] **Step 4: Chạy unit test và build Next.js**
  Chạy: `pnpm --filter @pickleslot/web test slot-selection` và `pnpm --filter @pickleslot/web build`
  Kết quả kỳ vọng: PASS.

- [ ] **Step 5: Commit**
```bash
git add apps/web/src/app/page.tsx apps/web/src/app/venues apps/web/src/components/booking
git commit -m "feat(web): build mobile-first realtime court calendar and venue discovery UI"
```

---

### Task 12: Trang Cổng Thanh Toán Giả Lập & Lịch Sử Đặt Sân Của Khách

**Files:**
- Tạo mới: `apps/web/src/app/mock-pay/[paymentCode]/page.tsx`
- Tạo mới: `apps/web/src/app/my-bookings/page.tsx`
- Tạo mới: `apps/web/src/components/booking/countdown-timer.tsx`

**Interfaces:**
- Sử dụng: `GET /api/mock-payments/:paymentCode`, `POST /api/mock-payments/:paymentCode/simulate`, `GET /api/bookings/me`, `POST /api/bookings/:id/cancel`
- Cung cấp:
  - Trang thanh toán giả lập phong cách VietQR có đồng hồ đếm ngược đến `expires_at`, chi tiết tạm tính / giảm giá / tổng thanh toán, và 3 nút thao tác (`Thanh toán thành công`, `Thanh toán thất bại`, `Demo: Gửi trùng Webhook x3 đồng thời` hiển thị trực tiếp JSON phản hồi kèm nhãn `idempotent: true`)
  - Trang lịch sử đặt sân của Khách có bộ lọc tab trạng thái, nút quay lại thanh toán tiếp và nút hủy đơn kèm giải thích quy tắc 2 tiếng

- [ ] **Step 1: Cài đặt `CountdownTimer`, `/mock-pay/[paymentCode]` và `/my-bookings`**
  Tính thời gian đếm ngược theo `expiresAt - Date.now()` để không bị lệch khi tab bị ngủ; khi hết giờ vô hiệu hóa nút thanh toán thường (nhưng cung cấp công tắc phụ *"Demo: Giả lập webhook thanh toán muộn sau khi hết hạn"* phục vụ buổi bảo vệ!) và hiển thị rõ trạng thái giao dịch.

- [ ] **Step 2: Chạy build & lint frontend**
  Chạy: `pnpm --filter @pickleslot/web build` và `pnpm --filter @pickleslot/web lint`
  Kết quả kỳ vọng: PASS (không lỗi).

- [ ] **Step 3: Commit**
```bash
git add apps/web/src/app/mock-pay apps/web/src/app/my-bookings apps/web/src/components/booking/countdown-timer.tsx
git commit -m "feat(web): add mock payment gateway demo page and customer bookings portal"
```

---

### Task 13: Dashboard Chủ Sân (`/owner/*`) & Dashboard Admin (`/admin/*`)

**Files:**
- Tạo mới: `apps/web/src/app/owner/layout.tsx`, `apps/web/src/app/owner/page.tsx`, `apps/web/src/app/owner/venues/page.tsx`, `apps/web/src/app/owner/pricing/page.tsx`, `apps/web/src/app/owner/blocks/page.tsx`, `apps/web/src/app/owner/promotions/page.tsx`, `apps/web/src/app/owner/bookings/page.tsx`
- Tạo mới: `apps/web/src/app/admin/layout.tsx`, `apps/web/src/app/admin/page.tsx`, `apps/web/src/app/admin/venues/page.tsx`, `apps/web/src/app/admin/users/page.tsx`, `apps/web/src/app/admin/promotions/page.tsx`, `apps/web/src/app/admin/reconciliation/page.tsx`

**Interfaces:**
- Sử dụng: Toàn bộ endpoint `/api/owner/*` và `/api/admin/*`, cơ chế kiểm tra quyền từ `useAuth()`
- Cung cấp:
  - Cổng Chủ sân đầy đủ: thẻ KPI + biểu đồ doanh thu (Recharts), quản lý cụm sân/sân lẻ (hiển thị cảnh báo số đơn sắp tới khi tắt sân), trình chỉnh sửa bảng giá `WEEKDAY`/`WEEKEND` có thanh báo mức phủ kín 100%, quản lý lịch chặn `CourtBlock`, quản lý đợt sale & voucher riêng cụm sân (kèm thanh tiến độ `used_count/max_uses`), danh sách booking có nút hủy kèm lý do + banner đọc cảnh báo thanh toán muộn.
  - Cổng Admin đầy đủ: KPI toàn hệ thống, hàng đợi duyệt cụm sân (hiện checklist điều kiện duyệt: >= 1 sân + bảng giá phủ kín 100%, nút Duyệt / Tạm ngưng), quản lý tài khoản (khóa/mở, nâng `CUSTOMER -> OWNER`), quản lý đợt sale toàn sàn, và bàn đối soát thanh toán muộn với nút bấm 1 chạm `Xác nhận đã hoàn tiền`.

- [ ] **Step 1: Cài đặt layout và các trang Dashboard Chủ sân**
  Bảo vệ tuyến `/owner/*` theo vai trò (`OWNER` hoặc `ADMIN`), bảng dữ liệu tự động chuyển sang dạng thẻ gọn gàng trên màn hình mobile 375px.

- [ ] **Step 2: Cài đặt layout và các trang Dashboard Admin**
  Bảo vệ tuyến `/admin/*` chỉ cho `ADMIN`, gắn badge đếm số cảnh báo `LATE_PAYMENT_NEEDS_REFUND` chưa xử lý ngay trên menu điều hướng.

- [ ] **Step 3: Chạy build & lint frontend**
  Chạy: `pnpm --filter @pickleslot/web build` và `pnpm --filter @pickleslot/web lint`
  Kết quả kỳ vọng: PASS.

- [ ] **Step 4: Commit**
```bash
git add apps/web/src/app/owner apps/web/src/app/admin
git commit -m "feat(web): implement owner and admin management dashboards"
```

---

### Task 14: Bộ Load Test `k6`, Kiểm Chứng Toàn Hệ Thống & Tài Liệu `README.md` Chuẩn CV

**Files:**
- Tạo mới: `scripts/load-test/booking-race.js`, `scripts/load-test/voucher-oversell.js`, `scripts/load-test/webhook-idempotency.js`, `scripts/load-test/README.md`
- Tạo mới: `README.md`

**Interfaces:**
- Sử dụng: API đang chạy (`http://localhost:4000/api`) kèm dữ liệu seed
- Cung cấp:
  - 3 kịch bản `k6` có ngưỡng khẳng định cứng (`thresholds`: `checks: ['rate==1.0']`, `http_5xx: ['count==0']`) chứng minh:
    1. `booking-race.js`: 100 VU → 1 khung giờ → `created_201 == 1`, `conflict_409 == 99`, `0` lỗi 5xx
    2. `voucher-oversell.js`: 100 VU → 100 khung giờ khác nhau + 1 mã voucher (`max_uses = 10`) → `created_201 == 10`, `conflict_409 == 90`, `0` lỗi 5xx
    3. `webhook-idempotency.js`: 10 VU → 1 webhook ký HMAC giống hệt nhau → `ok_200 == 10`, chỉ `1` lần xác nhận, `0` lỗi 5xx
  - File `README.md` chuẩn portfolio/CV (sơ đồ kiến trúc & sequence diagram bằng Mermaid, hướng dẫn khởi chạy local bằng 1 lệnh, kịch bản trình diễn bảo vệ đồ án với `BOOKING_HOLD_MINUTES_OVERRIDE=1`, bảng số liệu benchmark `k6` thực tế)

- [ ] **Step 1: Viết 3 kịch bản load test `k6` kèm assertion chuẩn xác**
  Mỗi kịch bản có hàm `setup()` tự đăng nhập tài khoản seed (hoặc tạo ngày test/voucher mới qua Admin API) để chạy lặp lại nhiều lần không cần reset tay DB.

- [ ] **Step 2: Chạy toàn bộ bộ test unit + integration + e2e của backend và build frontend**
  Chạy: `pnpm --filter @pickleslot/shared test`, `pnpm --filter @pickleslot/api test`, `pnpm --filter @pickleslot/api test:int`, `pnpm --filter @pickleslot/api test:e2e`, `pnpm --filter @pickleslot/web test`, `pnpm --filter @pickleslot/web build`
  Kết quả kỳ vọng: 100% PASS, 0 lỗi.

- [ ] **Step 3: Chạy 3 kịch bản `k6` trên API local (bằng `k6` cài sẵn hoặc `docker run grafana/k6`) và ghi số liệu thực tế vào `README.md`**
  Xác nhận `booking-race.js`, `voucher-oversell.js` và `webhook-idempotency.js` đều trả về exit code `0` và cập nhật bảng kết quả đo thực tế vào `README.md`.

- [ ] **Step 4: Commit**
```bash
git add scripts/load-test README.md
git commit -m "test(load): add k6 concurrency/oversell/idempotency proofs and project README"
```
