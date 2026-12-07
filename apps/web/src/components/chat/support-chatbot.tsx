'use client';

import * as React from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  ChatCircleDots,
  FacebookLogo,
  PaperPlaneTilt,
  PhoneCall,
  Robot,
  Sparkle,
  X,
} from '@phosphor-icons/react';
import { apiFetch } from '@/lib/api-client';
import {
  formatPromotionTag,
  type ActivePromotionItem,
} from '@/lib/booking-types';
import { cn } from '@/lib/cn';

interface ChatMessage {
  id: string;
  sender: 'bot' | 'user';
  text: string;
  links?: { label: string; href: string; external?: boolean }[];
}

const QUICK_REPLIES = [
  'Giá 3 hạng sân?',
  'Sân VIP & Luxury có gì?',
  'Mã giảm giá hiện có?',
  'Cách đặt & hủy sân?',
  'Liên hệ chủ sân',
] as const;

const HOTLINE_DISPLAY = '0905467532';
const HOTLINE_HREF = 'tel:0905467532';
const FACEBOOK_URL = 'https://www.facebook.com/huy.vo.59895';

function buildBotReply(
  question: string,
  activePromos: ActivePromotionItem[],
): Omit<ChatMessage, 'id' | 'sender'> {
  const q = question.toLowerCase().normalize('NFC');

  if (
    q.includes('giá') ||
    q.includes('bao nhiêu') ||
    q.includes('bảng giá') ||
    q.includes('3 hạng') ||
    q.includes('hạng sân')
  ) {
    return {
      text:
        'Bảng giá 9 sân tại PickleSlot (Thảo Điền Pickleball Club):\n' +
        '• Sân Thường (3 sân): 160.000đ – 280.000đ/giờ — Mặt sân ngoài trời chuẩn USAPA.\n' +
        '• Sân Hạng VIP (3 sân): 220.000đ – 340.000đ/giờ — Mái che LED & phục vụ nước uống miễn phí.\n' +
        '• Sân Hạng Luxury (3 sân): 300.000đ – 420.000đ/giờ — Trong nhà điều hòa, phục vụ nước uống & trái cây tươi.\n' +
        'Giá thay đổi theo khung giờ thường / giờ vàng và ngày thường / cuối tuần.',
      links: [{ label: 'Xem hướng dẫn & bảng giá', href: '/huong-dan' }],
    };
  }

  if (
    q.includes('vip') ||
    q.includes('luxury') ||
    q.includes('tiện ích') ||
    q.includes('nước') ||
    q.includes('trái cây') ||
    q.includes('có gì')
  ) {
    return {
      text:
        'Điểm khác biệt của 3 hạng sân:\n' +
        '• Sân Thường (Sân 1, 2, 3): Mặt sân thi đấu ngoài trời chuẩn USAPA, thoáng mát.\n' +
        '• Sân Hạng VIP (Sân 1, 2, 3): Mái che cao cấp, đèn chống chói và phục vụ nước uống miễn phí suốt buổi chơi.\n' +
        '• Sân Hạng Luxury (Sân 1, 2, 3): Không gian trong nhà điều hòa mát lạnh, phục vụ nước uống & trái cây tươi miễn phí.',
    };
  }

  if (
    q.includes('mã') ||
    q.includes('giảm giá') ||
    q.includes('khuyến mãi') ||
    q.includes('voucher') ||
    q.includes('sale') ||
    q.includes('pickle50')
  ) {
    const promoLines =
      activePromos.length > 0
        ? activePromos
            .slice(0, 3)
            .map(
              (p) =>
                `• ${p.name}: giảm ${formatPromotionTag(p.discountType, p.discountValue)}${p.code ? ` (Mã: ${p.code})` : ' (Tự động áp dụng)'}`,
            )
            .join('\n')
        : '• Đợt Sale tự động đang áp dụng trực tiếp khi giữ chỗ.';
    return {
      text:
        `Ưu đãi hiện có tại PickleSlot:\n${promoLines}\n` +
        '• Mã voucher nổi bật: PICKLE50 — Nhập ở bước chọn khung giờ để được giảm thêm ngay khi đặt sân!',
    };
  }

  if (
    q.includes('hủy') ||
    q.includes('cách đặt') ||
    q.includes('hướng dẫn') ||
    q.includes('giữ chỗ') ||
    q.includes('thanh toán')
  ) {
    return {
      text:
        'Quy trình đặt & hủy sân tại PickleSlot:\n' +
        '1. Chọn khung giờ & thời lượng (1–4 giờ) hoặc chọn trực tiếp 1 trong 9 sân.\n' +
        '2. Nhập mã ưu đãi (ví dụ PICKLE50) và bấm giữ chỗ — hệ thống khóa sân trong 10 phút chống trùng lịch.\n' +
        '3. Thanh toán nhanh qua VietQR để xác nhận ngay lập tức.\n' +
        '• Chính sách hủy: Miễn phí hủy trước giờ chơi tối thiểu 2 tiếng trong mục "Lịch của tôi".',
      links: [
        { label: 'Xem hướng dẫn chi tiết', href: '/huong-dan' },
        { label: 'Mở Lịch của tôi', href: '/my-bookings' },
      ],
    };
  }

  if (
    q.includes('liên hệ') ||
    q.includes('chủ sân') ||
    q.includes('hotline') ||
    q.includes('số điện thoại') ||
    q.includes('facebook') ||
    q.includes('sđt')
  ) {
    return {
      text:
        `Bạn có thể liên hệ trực tiếp với chủ sân PickleSlot qua:\n` +
        `• Hotline: ${HOTLINE_DISPLAY} (06:00 – 22:00 mỗi ngày)\n` +
        `• Facebook: Nhắn tin trực tiếp cho quản lý sân.`,
      links: [
        { label: `Gọi ${HOTLINE_DISPLAY}`, href: HOTLINE_HREF, external: true },
        { label: 'Nhắn Facebook chủ sân', href: FACEBOOK_URL, external: true },
      ],
    };
  }

  return {
    text:
      'Cảm ơn bạn đã nhắn cho PickleSlot! Mình có thể hỗ trợ nhanh về:\n' +
      '• Giá 3 hạng sân (Thường, VIP, Luxury)\n' +
      '• Tiện ích nước uống miễn phí & trái cây tươi\n' +
      '• Mã giảm giá PICKLE50 & ưu đãi hiện có\n' +
      '• Hướng dẫn đặt sân, giữ chỗ 10 phút & chính sách hủy trước 2 giờ\n' +
      `Hoặc gọi trực tiếp Hotline ${HOTLINE_DISPLAY} để được hỗ trợ ngay!`,
    links: [
      { label: `Gọi ${HOTLINE_DISPLAY}`, href: HOTLINE_HREF, external: true },
      { label: 'Xem hướng dẫn', href: '/huong-dan' },
    ],
  };
}

export function SupportChatbot() {
  const [isOpen, setIsOpen] = React.useState(false);
  const [inputValue, setInputValue] = React.useState('');
  const [messages, setMessages] = React.useState<ChatMessage[]>([
    {
      id: 'welcome',
      sender: 'bot',
      text: 'Xin chào! Mình là trợ lý PickleSlot. Bạn cần tư vấn về 9 sân (Thường, VIP, Luxury), giá giờ chơi hay mã giảm giá PICKLE50?',
    },
  ]);
  const listRef = React.useRef<HTMLDivElement>(null);

  const activePromosQuery = useQuery({
    queryKey: ['active-promotions'],
    queryFn: () => apiFetch<ActivePromotionItem[]>('/api/promotions/active'),
    staleTime: 60_000,
    enabled: isOpen,
  });

  React.useEffect(() => {
    if (isOpen && listRef.current) {
      listRef.current.scrollTop = listRef.current.scrollHeight;
    }
  }, [messages, isOpen]);

  function handleSend(rawText: string): void {
    const trimmed = rawText.trim();
    if (!trimmed) return;

    const userMsg: ChatMessage = {
      id: `u-${Date.now()}`,
      sender: 'user',
      text: trimmed,
    };
    const reply = buildBotReply(trimmed, activePromosQuery.data ?? []);
    const botMsg: ChatMessage = {
      id: `b-${Date.now() + 1}`,
      sender: 'bot',
      ...reply,
    };

    setMessages((prev) => [...prev, userMsg, botMsg]);
    setInputValue('');
  }

  return (
    <div className="fixed bottom-20 right-4 z-50 md:bottom-6 md:right-6">
      {isOpen ? (
        <div
          role="dialog"
          aria-label="Trợ lý hỗ trợ khách hàng PickleSlot"
          className="mb-3 flex h-[470px] max-h-[75dvh] w-[calc(100vw-2rem)] max-w-[380px] flex-col overflow-hidden rounded-3xl border border-border bg-card shadow-soft-lg"
        >
          {/* Header */}
          <div className="flex items-center justify-between gap-2 bg-primary-hover px-4 py-3.5 text-white dark:bg-primary dark:text-[#052E16]">
            <div className="flex items-center gap-2.5">
              <span className="inline-flex h-9 w-9 items-center justify-center rounded-xl bg-white/20">
                <Robot size={20} weight="fill" aria-hidden="true" />
              </span>
              <div>
                <p className="font-heading text-base font-bold leading-tight">
                  Trợ lý PickleSlot
                </p>
                <p className="flex items-center gap-1 text-[11px] opacity-90">
                  <Sparkle size={11} weight="fill" aria-hidden="true" />
                  <span>Hỗ trợ đặt sân 24/7</span>
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setIsOpen(false)}
              aria-label="Đóng hộp thoại hỗ trợ"
              className="inline-flex h-9 w-9 items-center justify-center rounded-xl bg-white/15 transition-colors hover:bg-white/25"
            >
              <X size={18} weight="bold" />
            </button>
          </div>

          {/* Messages */}
          <div
            ref={listRef}
            className="flex flex-1 flex-col gap-3 overflow-y-auto bg-background/60 p-4"
          >
            {messages.map((msg) => (
              <div
                key={msg.id}
                className={cn(
                  'flex flex-col gap-1.5',
                  msg.sender === 'user' ? 'items-end' : 'items-start',
                )}
              >
                <div
                  className={cn(
                    'max-w-[88%] whitespace-pre-line rounded-2xl px-3.5 py-2.5 text-xs leading-relaxed shadow-sm sm:text-[13px]',
                    msg.sender === 'user'
                      ? 'rounded-br-sm bg-primary-hover text-white dark:bg-primary dark:text-[#052E16]'
                      : 'rounded-bl-sm border border-border bg-card text-foreground',
                  )}
                >
                  {msg.text}
                </div>
                {msg.links && msg.links.length > 0 ? (
                  <div className="flex flex-wrap gap-1.5">
                    {msg.links.map((link) =>
                      link.external ? (
                        <a
                          key={link.href}
                          href={link.href}
                          target={link.href.startsWith('http') ? '_blank' : undefined}
                          rel={
                            link.href.startsWith('http')
                              ? 'noopener noreferrer'
                              : undefined
                          }
                          className="inline-flex items-center gap-1 rounded-full border border-primary/40 bg-card px-2.5 py-1 text-[11px] font-semibold text-primary-hover transition-colors hover:bg-primary/10 dark:text-primary"
                        >
                          {link.href.startsWith('tel:') ? (
                            <PhoneCall size={12} weight="fill" aria-hidden="true" />
                          ) : (
                            <FacebookLogo size={12} weight="fill" aria-hidden="true" />
                          )}
                          <span>{link.label}</span>
                        </a>
                      ) : (
                        <a
                          key={link.href}
                          href={link.href}
                          className="inline-flex items-center gap-1 rounded-full border border-primary/40 bg-card px-2.5 py-1 text-[11px] font-semibold text-primary-hover transition-colors hover:bg-primary/10 dark:text-primary"
                        >
                          <span>{link.label}</span>
                        </a>
                      ),
                    )}
                  </div>
                ) : null}
              </div>
            ))}
          </div>

          {/* Quick Reply Chips */}
          <div className="flex gap-1.5 overflow-x-auto border-t border-border bg-card px-3 py-2">
            {QUICK_REPLIES.map((chip) => (
              <button
                key={chip}
                type="button"
                onClick={() => handleSend(chip)}
                className="shrink-0 rounded-full border border-primary/35 bg-muted px-3 py-1.5 text-[11px] font-semibold text-primary-hover transition-colors hover:bg-primary/15 dark:text-primary"
              >
                {chip}
              </button>
            ))}
          </div>

          {/* Input */}
          <form
            onSubmit={(event) => {
              event.preventDefault();
              handleSend(inputValue);
            }}
            className="flex items-center gap-2 border-t border-border bg-card p-2.5"
          >
            <input
              type="text"
              value={inputValue}
              onChange={(event) => setInputValue(event.target.value)}
              placeholder="Nhập câu hỏi của bạn..."
              aria-label="Nhập câu hỏi hỗ trợ"
              className="min-h-[40px] flex-1 rounded-xl border border-border bg-background px-3 text-xs font-medium text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
            />
            <button
              type="submit"
              aria-label="Gửi tin nhắn"
              className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-primary-hover text-white transition-all hover:brightness-95 dark:bg-primary dark:text-[#052E16]"
            >
              <PaperPlaneTilt size={18} weight="fill" />
            </button>
          </form>
        </div>
      ) : null}

      <button
        type="button"
        onClick={() => setIsOpen((prev) => !prev)}
        aria-expanded={isOpen}
        aria-label={isOpen ? 'Đóng trợ lý PickleSlot' : 'Mở trợ lý hỗ trợ PickleSlot'}
        className="ml-auto inline-flex h-14 items-center gap-2 rounded-full bg-primary-hover px-4 font-semibold text-white shadow-soft-lg transition-transform hover:scale-[1.03] active:scale-[0.98] dark:bg-primary dark:text-[#052E16]"
      >
        {isOpen ? (
          <X size={22} weight="bold" aria-hidden="true" />
        ) : (
          <ChatCircleDots size={24} weight="fill" aria-hidden="true" />
        )}
        <span className="hidden text-sm sm:inline">
          {isOpen ? 'Đóng hỗ trợ' : 'Hỗ trợ'}
        </span>
      </button>
    </div>
  );
}
