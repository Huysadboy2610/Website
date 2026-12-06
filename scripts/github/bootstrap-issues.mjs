#!/usr/bin/env node
/**
 * Bootstrap GitHub Labels, 5 Milestones, and 14 Issues for PickleSlot on Huysadboy2610/Website.
 *
 * Usage (PowerShell):
 *   $env:GITHUB_TOKEN = "ghp_your_token_with_repo_scope"
 *   node scripts/github/bootstrap-issues.mjs
 *
 * Optional: pass --create-pr to also open the Pull Request (feat/pickleslot-v1 -> main)
 * referencing `Closes #1..#14` right after creating the 14 issues!
 */

const OWNER = process.env.GITHUB_OWNER || 'Huysadboy2610';
const REPO = process.env.GITHUB_REPO || 'Website';
const TOKEN = process.env.GITHUB_TOKEN;
const CREATE_PR = process.argv.includes('--create-pr');

if (!TOKEN) {
  console.error('Missing GITHUB_TOKEN environment variable (needs `repo` scope).');
  console.error('PowerShell: $env:GITHUB_TOKEN="ghp_xxx"; node scripts/github/bootstrap-issues.mjs');
  process.exit(1);
}

const API = `https://api.github.com/repos/${OWNER}/${REPO}`;

async function gh(path, options = {}) {
  const res = await fetch(`${API}${path}`, {
    ...options,
    headers: {
      Accept: 'application/vnd.github+json',
      Authorization: `Bearer ${TOKEN}`,
      'X-GitHub-Api-Version': '2022-11-28',
      'Content-Type': 'application/json',
      ...(options.headers || {}),
    },
  });
  const text = await res.text();
  const data = text ? JSON.parse(text) : null;
  if (!res.ok) {
    const err = new Error(`GitHub API ${options.method || 'GET'} ${path} failed (${res.status}): ${text}`);
    err.status = res.status;
    err.data = data;
    throw err;
  }
  return data;
}

const LABELS = [
  { name: 'feat', color: '0284c7', description: 'Tính năng mới' },
  { name: 'infra', color: '64748b', description: 'Hạ tầng, monorepo, Docker, CI/CD' },
  { name: 'security', color: 'dc2626', description: 'Bảo mật, Auth, RBAC, HMAC' },
  { name: 'testing', color: '059669', description: 'Unit, Integration, E2E & Load testing' },
  { name: 'docs', color: '0ea5e9', description: 'Tài liệu thiết kế, ADR, README' },
  { name: 'area:shared', color: '7c3aed', description: 'Gói @pickleslot/shared' },
  { name: 'area:db', color: 'b45309', description: 'PostgreSQL, Prisma, SQL constraints' },
  { name: 'area:api', color: '2563eb', description: 'Backend NestJS API' },
  { name: 'area:web', color: '10b981', description: 'Frontend Next.js Mobile-First UI' },
  { name: 'area:concurrency', color: 'd97706', description: 'Redis Lock, btree_gist, Anti-oversell' },
  { name: 'area:load-test', color: '16a34a', description: 'Kịch bản kiểm chứng tải cao k6' },
  { name: 'P0-critical', color: 'b91c1c', description: 'Ưu tiên cốt lõi bắt buộc' },
  { name: 'P1-high', color: 'ea580c', description: 'Ưu tiên cao' },
  { name: 'P2-medium', color: 'ca8a04', description: 'Ưu tiên trung bình' },
];

const MILESTONES = [
  {
    key: 'M1',
    title: 'M1: Nền Tảng, Ràng Buộc DB & Phân Quyền',
    description:
      'Chạy được Docker Compose (PostgreSQL 16 + Redis 7), migration ràng buộc btree_gist/CHECK xanh, seed đủ dữ liệu demo, Auth + xoay vòng refresh token và phân quyền 3 vai trò.',
  },
  {
    key: 'M2',
    title: 'M2: Quản Lý Cụm Sân, Bảng Giá UTC+7 & Đợt Sale / Voucher',
    description:
      'Chủ sân cấu hình cụm sân, sân lẻ, bảng giá phủ kín 100% theo giờ Việt Nam, lịch chặn không đè booking, và tạo được cả đợt Sale tự động lẫn mã Voucher giới hạn lượt.',
  },
  {
    key: 'M3',
    title: 'M3: Lõi Concurrency 2 Lớp, Webhook HMAC, Tự Hủy & Thống Kê',
    description:
      'Chứng minh 0% double-booking (kể cả khi bypass Redis), 0% oversell voucher, webhook ký HMAC chống trùng/thanh toán muộn, tự hủy quá hạn 2 tầng và Analytics.',
  },
  {
    key: 'M4',
    title: 'M4: Giao Diện Mobile-First, Lịch Realtime & Dashboard Quản Trị',
    description:
      'Trải nghiệm đủ 3 vai trò trên mobile (375px) & desktop (1440px), chuẩn Design System PickleSlot (ui-ux-pro-max), lịch realtime Socket.IO và cổng thanh toán giả lập.',
  },
  {
    key: 'M5',
    title: 'M5: Kiểm Chứng Tải Cao (k6) & Hồ Sơ Bảo Vệ / CV',
    description:
      '100% test tự động xanh, 3 kịch bản k6 đạt ngưỡng 0 lỗi 5xx / 0% double-booking / 0% oversell và README.md hoàn chỉnh cho đồ án / CV.',
  },
];

const ISSUES = [
  {
    milestone: 'M1',
    title: '[Infra] Khởi tạo monorepo, Docker Compose, gói @pickleslot/shared, GLOSSARY & ADR',
    labels: ['infra', 'docs', 'area:shared', 'P0-critical'],
    body: `**Map:** Task 1 · **Phụ thuộc:** Không

### Tiêu chí nghiệm thu (AC)
- [x] Khởi tạo nhánh \`main\`, có \`docker-compose.yml\` chạy PostgreSQL 16 & Redis 7 có healthcheck.
- [x] Có \`GLOSSARY.md\`, \`docs/adr/0001-hybrid-concurrency-control.md\`, \`docs/adr/0002-webhook-idempotency-and-late-payment.md\`.
- [x] \`@pickleslot/shared\` build & pass 100% unit test cho \`splitIntoThirtyMinBuckets\` và \`toVenueLocalParts\` (\`Asia/Ho_Chi_Minh\`).`,
  },
  {
    milestone: 'M1',
    title: '[DB/API] Khởi tạo NestJS, Prisma Schema, ràng buộc btree_gist/CHECK và Seed Data',
    labels: ['infra', 'area:api', 'area:db', 'P0-critical'],
    body: `**Map:** Task 2 · **Phụ thuộc:** #1

### Tiêu chí nghiệm thu (AC)
- [x] Bật \`btree_gist\`, có ràng buộc \`bookings_no_overlapping_active_slots\` (chặn \`23P01\`), \`promotions_used_count_within_limit\` (chặn \`23514\`), GiST index trên \`court_blocks\` và unique case-insensitive cho \`promotions.code\`.
- [x] Script \`seed.ts\` chạy lặp lại an toàn: 5 tài khoản demo, 3 cụm sân duyệt sẵn, 12 sân, bảng giá phủ kín 100%, 1 \`AUTO_CAMPAIGN\` (-15%) và 1 mã \`PICKLE50\` (\`max_uses = 10\`).
- [x] Integration test \`db-constraints.integration.spec.ts\` xanh 100%.`,
  },
  {
    milestone: 'M1',
    title: '[Security] Xác thực Argon2, xoay vòng Refresh Token HttpOnly & RBAC 3 vai trò',
    labels: ['feat', 'security', 'area:api', 'P0-critical'],
    body: `**Map:** Task 3 · **Phụ thuộc:** #2

### Tiêu chí nghiệm thu (AC)
- [x] Đăng ký công khai chỉ nhận \`CUSTOMER\` / \`OWNER\`, gửi \`ADMIN\` bị chặn \`400\`.
- [x] Refresh token xoay vòng và lưu dạng hash; dùng lại token cũ trả \`401\` và thu hồi toàn bộ phiên.
- [x] Admin xem/khóa/mở tài khoản và nâng quyền \`CUSTOMER -> OWNER\`; e2e test \`auth.e2e-spec.ts\` xanh.`,
  },
  {
    milestone: 'M2',
    title: '[API] Cụm sân, Sân lẻ, Bảng giá UTC+7 phủ kín 100% & Lịch chặn (CourtBlock)',
    labels: ['feat', 'area:api', 'P0-critical'],
    body: `**Map:** Task 4 · **Phụ thuộc:** #3

### Tiêu chí nghiệm thu (AC)
- [x] Tính giá chính xác qua ranh giới ngày UTC/UTC+7 và vắt ngang giờ thường–giờ vàng; rule theo sân ghi đè đúng từng bucket 30 phút.
- [x] Admin chỉ duyệt được cụm sân khi có >= 1 sân và bảng giá mặc định phủ kín 100% \`WEEKDAY\` & \`WEEKEND\`.
- [x] Chủ sân không thể sửa cụm sân/lịch chặn của chủ sân khác (\`403\`); khóa cụm sân/tắt sân giữ nguyên booking \`CONFIRMED\` và trả số đơn bị ảnh hưởng.`,
  },
  {
    milestone: 'M2',
    title: '[API] Module Đợt Sale (AUTO_CAMPAIGN) & Voucher chống oversell (VOUCHER_CODE)',
    labels: ['feat', 'area:api', 'area:concurrency', 'P0-critical'],
    body: `**Map:** Task 5 · **Phụ thuộc:** #4

### Tiêu chí nghiệm thu (AC)
- [x] Admin tạo khuyến mãi toàn sàn; Chủ sân chỉ tạo được cho cụm sân của mình (\`403\` nếu trái quyền).
- [x] Endpoint preview trả đúng mức giảm (tối đa 1 ưu đãi/đơn, không cộng dồn).
- [x] \`reservePromotionInTx\` khóa \`FOR UPDATE\` chống oversell + kiểm tra \`per_user_limit\`; \`releasePromotionInTx\` gọi lặp nhiều lần vẫn chỉ hoàn lượt đúng 1 lần.`,
  },
  {
    milestone: 'M3',
    title: '[Infra/API] Lưới lịch trống (Availability) & Adapter Redis Lua Lock, BullMQ, Socket.IO',
    labels: ['feat', 'area:api', 'area:concurrency', 'P0-critical'],
    body: `**Map:** Task 6 · **Phụ thuộc:** #4, #5

### Tiêu chí nghiệm thu (AC)
- [x] \`RedisSlotLockAdapter\` khóa nhiều bucket bằng Lua script nguyên tử (all-or-nothing) và mở khóa có đối chiếu token.
- [x] \`GET /api/venues/:slug/availability\` gộp chính xác trạng thái sân và giá gốc gạch ngang + giá sale.
- [x] \`SocketIoRealtimeGateway\` chạy với Redis Pub/Sub adapter, phát sự kiện \`court.slot.updated\` theo room \`venue:{id}:date:{YYYY-MM-DD}\`.`,
  },
  {
    milestone: 'M3',
    title: '[Core] Booking Engine 2 lớp Concurrency, Hủy đơn & Tự hủy quá hạn 2 tầng',
    labels: ['feat', 'area:api', 'area:concurrency', 'P0-critical'],
    body: `**Map:** Task 7 · **Phụ thuộc:** #6

### Tiêu chí nghiệm thu (AC)
- [x] 20 request đồng thời vào 1 slot → đúng 1 \`201\`, 19 \`409\`; bypass Redis vẫn 100% an toàn nhờ PostgreSQL \`btree_gist\`.
- [x] 20 request đồng thời săn 5 mã voucher trên 20 slot khác nhau → đúng 5 thành công, 15 \`PROMOTION_EXHAUSTED\`.
- [x] BullMQ worker + Cron sweeper (khóa leader Redis) tự hủy đúng hạn và hoàn lượt khuyến mãi đúng 1 lần; hỗ trợ \`Idempotency-Key\` và đơn 0 VND xác nhận thẳng.`,
  },
  {
    milestone: 'M3',
    title: '[Payments] Cổng thanh toán giả lập, Webhook ký HMAC & Đối soát thanh toán muộn',
    labels: ['feat', 'security', 'area:api', 'P0-critical'],
    body: `**Map:** Task 8 · **Phụ thuộc:** #7

### Tiêu chí nghiệm thu (AC)
- [x] Xác thực HMAC-SHA256 trên \`req.rawBody\` bằng \`timingSafeEqual\` và chặn timestamp lệch > 300s (\`401\`).
- [x] 5 webhook trùng \`providerEventId\` bắn song song chỉ xử lý đúng 1 lần (\`idempotent: true\`).
- [x] Webhook \`FAILED\` hủy đơn nhả sân ngay; webhook \`SUCCEEDED\` đến sau khi \`EXPIRED\` giữ nguyên \`EXPIRED\`, ghi \`LATE_PAYMENT_NEEDS_REFUND\` để Admin đối soát hoàn tiền (Chủ sân xem read-only).`,
  },
  {
    milestone: 'M3',
    title: '[API] Thống kê doanh thu, tỷ lệ lấp đầy & KPI toàn hệ thống (Analytics)',
    labels: ['feat', 'area:api', 'P1-high'],
    body: `**Map:** Task 9 · **Phụ thuộc:** #7, #8

### Tiêu chí nghiệm thu (AC)
- [x] \`/api/owner/analytics\` tính đúng doanh thu đơn \`CONFIRMED\`, tổng tiền giảm giá và tỷ lệ lấp đầy sân (chặn \`403\` nếu truy vấn cụm sân người khác, giới hạn biên độ tối đa 366 ngày).
- [x] \`/api/admin/analytics\` thống kê đúng GMV, số cụm sân chờ duyệt và số cảnh báo thanh toán muộn chưa hoàn tiền.`,
  },
  {
    milestone: 'M4',
    title: '[Web] Khởi tạo Next.js, hệ Design Tokens (ui-ux-pro-max) & luồng Auth',
    labels: ['feat', 'area:web', 'P0-critical'],
    body: `**Map:** Task 10 · **Phụ thuộc:** #3

### Tiêu chí nghiệm thu (AC)
- [x] Áp dụng bảng màu sân Pickleball, font \`Barlow Condensed\` + \`Barlow\` (tiếng Việt), Phosphor Icons, Light/Dark mode đạt contrast >= 4.5:1.
- [x] \`apiFetch\` tự động refresh token single-flight khi gặp \`401\`; \`/register\` có thẻ chọn \`CUSTOMER\`/\`OWNER\`; \`/login\` có nút điền nhanh tài khoản demo.`,
  },
  {
    milestone: 'M4',
    title: '[Web] Trang khám phá cụm sân, banner Sale & Lưới lịch Realtime trên Mobile',
    labels: ['feat', 'area:web', 'P0-critical'],
    body: `**Map:** Task 11 · **Phụ thuộc:** #6, #7, #10

### Tiêu chí nghiệm thu (AC)
- [x] Trang chủ hiển thị banner đợt Sale, lọc quận, badge \`SALE\` trên thẻ cụm sân.
- [x] Lịch mobile có thanh chọn 14 ngày, chuyển đổi xem theo sân / ma trận ngang, vùng chạm >= 44×44px, giá gốc gạch ngang + giá sale, ô nhập mã voucher preview ngay, cập nhật realtime qua Socket.IO và thông báo rõ khi bị tranh mất chỗ (\`409\`).`,
  },
  {
    milestone: 'M4',
    title: '[Web] Trang thanh toán giả lập (đếm ngược + nút test webhook x3) & Lịch sử đặt sân',
    labels: ['feat', 'area:web', 'P0-critical'],
    body: `**Map:** Task 12 · **Phụ thuộc:** #8, #11

### Tiêu chí nghiệm thu (AC)
- [x] \`/mock-pay/[paymentCode]\` có đồng hồ đếm ngược chuẩn, 3 nút demo (\`Thành công\`, \`Thất bại\`, \`Gửi trùng Webhook x3\`) + công tắc demo thanh toán muộn khi hết hạn.
- [x] \`/my-bookings\` phân tab rõ ràng, cho quay lại thanh toán tiếp và hủy đơn đúng quy tắc 2 tiếng.`,
  },
  {
    milestone: 'M4',
    title: '[Web] Dashboard Chủ sân (/owner/*) & Dashboard Admin (/admin/*)',
    labels: ['feat', 'area:web', 'P1-high'],
    body: `**Map:** Task 13 · **Phụ thuộc:** #4, #5, #8, #9, #10

### Tiêu chí nghiệm thu (AC)
- [x] Chủ sân quản lý cụm sân/sân lẻ, chỉnh bảng giá có thanh báo phủ kín 100%, tạo \`CourtBlock\`, tạo đợt Sale/Voucher theo dõi tiến độ \`used_count/max_uses\`, hủy đơn kèm lý do và xem biểu đồ doanh thu.
- [x] Admin duyệt/tạm ngưng cụm sân (có checklist điều kiện), quản lý người dùng, tạo đợt Sale toàn sàn và xử lý hoàn tiền tại bàn đối soát thanh toán muộn.`,
  },
  {
    milestone: 'M5',
    title: '[QA/Docs] Bộ 3 kịch bản load test k6 & README.md chuẩn bảo vệ đồ án / CV',
    labels: ['testing', 'docs', 'area:load-test', 'P0-critical'],
    body: `**Map:** Task 14 · **Phụ thuộc:** #11, #12, #13

### Tiêu chí nghiệm thu (AC)
- [x] \`booking-race.js\` (100 VU → 1 slot): đúng 1 \`201\`, 99 \`409\`, 0 \`5xx\`.
- [x] \`voucher-oversell.js\` (100 VU → 10 mã trên 100 slot khác nhau): đúng 10 \`201\`, 90 \`409\`, 0 \`5xx\`.
- [x] \`webhook-idempotency.js\` (10 VU → 1 webhook): 10 \`200\`, đúng 1 lần xác nhận, 0 \`5xx\`.
- [x] \`README.md\` có sơ đồ Mermaid (kiến trúc + luồng concurrency), hướng dẫn chạy 1 lệnh, kịch bản bảo vệ với \`BOOKING_HOLD_MINUTES_OVERRIDE=1\` và bảng số liệu đo \`k6\` thực tế.`,
  },
];

async function main() {
  console.log(`Bootstrapping Labels, Milestones & Issues on ${OWNER}/${REPO}...`);

  // 1. Labels (idempotent)
  const existingLabels = new Set((await gh('/labels?per_page=100')).map((l) => l.name));
  for (const label of LABELS) {
    if (existingLabels.has(label.name)) {
      console.log(`  [skip label] ${label.name}`);
      continue;
    }
    await gh('/labels', { method: 'POST', body: JSON.stringify(label) });
    console.log(`  [created label] ${label.name}`);
  }

  // 2. Milestones (idempotent)
  const existingMilestones = await gh('/milestones?state=all&per_page=100');
  const milestoneNumberByKey = {};
  for (const ms of MILESTONES) {
    const found = existingMilestones.find((m) => m.title === ms.title);
    if (found) {
      milestoneNumberByKey[ms.key] = found.number;
      console.log(`  [skip milestone] #${found.number} ${ms.title}`);
    } else {
      const created = await gh('/milestones', {
        method: 'POST',
        body: JSON.stringify({ title: ms.title, description: ms.description }),
      });
      milestoneNumberByKey[ms.key] = created.number;
      console.log(`  [created milestone] #${created.number} ${ms.title}`);
    }
  }

  // 3. Issues (idempotent by exact title)
  const existingIssues = await gh('/issues?state=all&per_page=100');
  const issueNumbers = [];
  for (const issue of ISSUES) {
    const found = existingIssues.find((i) => !i.pull_request && i.title === issue.title);
    if (found) {
      issueNumbers.push(found.number);
      console.log(`  [skip issue] #${found.number} ${issue.title}`);
      continue;
    }
    const created = await gh('/issues', {
      method: 'POST',
      body: JSON.stringify({
        title: issue.title,
        body: issue.body,
        labels: issue.labels,
        milestone: milestoneNumberByKey[issue.milestone],
      }),
    });
    issueNumbers.push(created.number);
    console.log(`  [created issue] #${created.number} ${issue.title}`);
  }

  console.log(`\nDone! Issue numbers: ${issueNumbers.map((n) => `#${n}`).join(', ')}`);

  if (CREATE_PR) {
    const closesLines = issueNumbers.map((n) => `Closes #${n}`).join('\n');
    const prBody = `## Summary

\`\`\`text
PickleSlot (Multi-Venue Pickleball Booking Platform)
├── packages/shared/       # Domain enums, UTC+7 30-min buckets, Zod schemas
├── apps/api/              # NestJS 11 + Prisma 6 + PostgreSQL 16 (btree_gist) + Redis 7 + BullMQ + Socket.IO
│   ├── auth/              # Argon2, JWT (15m) + rotated HttpOnly refresh tokens, RBAC (CUSTOMER/OWNER/ADMIN)
│   ├── venues/            # Venues, Courts, 100%-coverage UTC+7 PricingRules, CourtBlocks, approval gates
│   ├── promotions/        # AUTO_CAMPAIGN & VOUCHER_CODE (FOR UPDATE anti-oversell + idempotent release)
│   ├── availability/      # Per-court 30-min grid merging hours, pricing, sales, bookings, and blocks
│   ├── bookings/          # Layer 1 Redis Lua Lock + Layer 2 PostgreSQL EXCLUDE USING gist + BullMQ/Cron expiry
│   ├── payments/          # Mock VietQR + raw-body HMAC-SHA256 webhooks + LATE_PAYMENT_NEEDS_REFUND desk
│   └── analytics/         # Owner revenue/utilization & Admin GMV/alert KPIs
├── apps/web/              # Next.js 15 Mobile-First UI (ui-ux-pro-max, Light/Dark, Phosphor icons, Socket.IO)
└── scripts/load-test/     # 3 k6 proofs (booking-race, voucher-oversell, webhook-idempotency)
\`\`\`

## Evidence

- **Before:** Empty repository (\`main\` held only design spec & implementation plan at \`2f48e5a\`).
- **After:**
  - **Automated Tests:** 22 suites / **136/136 passed** (\`@pickleslot/shared\` 9/9, \`@pickleslot/api\` 28 unit + 16 integration + 50 e2e, \`@pickleslot/web\` 33/33), ESLint 0 errors/warnings, full build (\`shared -> api -> web\` 18/18 routes) passing.
  - **k6 Load Tests (\`grafana/k6\`, 0 \`5xx\`, 100% checks):**
    - \`booking-race.js\` (100 VUs → 1 slot): **1 \`201\` / 99 \`409\`** (p95 \`237.72ms\`)
    - \`voucher-oversell.js\` (100 VUs → 10 vouchers): **10 \`201\` / 90 \`409\`** (p95 \`1.09s\`)
    - \`webhook-idempotency.js\` (10 VUs → 1 signed webhook): **10 \`200\`** (1 processed + 9 idempotent replays, p95 \`66.58ms\`)

## Merge Danger

**Door:** Two-way (greenfield v1 release into empty \`main\`; reversible via revert commit).

**Blast Radius:** Greenfield (no existing production consumers; initial PostgreSQL migration enables \`btree_gist\` and creates all 11 tables).

## Linked Issues
${closesLines}
`;
    const pr = await gh('/pulls', {
      method: 'POST',
      body: JSON.stringify({
        title: 'feat: PickleSlot v1 — Multi-Venue Pickleball Booking Platform',
        head: 'feat/pickleslot-v1',
        base: 'main',
        body: prBody,
      }),
    });
    console.log(`\nPull Request created: ${pr.html_url}`);
  }
}

main().catch((err) => {
  console.error(err.message);
  process.exit(1);
});
