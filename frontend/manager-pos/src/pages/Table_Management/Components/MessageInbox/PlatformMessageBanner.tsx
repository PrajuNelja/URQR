import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useLocation, useNavigate } from "@tanstack/react-router";
import { BellRing, X } from "lucide-react";

import { useAuthStore } from "../../../../lib/authStore";
import {
  HOTEL_MESSAGES_KEY,
  getHotelMessages,
} from "../../../../lib/hotelMessageApi";

export function PlatformMessageBanner() {
  const navigate = useNavigate();
  const pathname = useLocation({ select: (loc) => loc.pathname });
  const role = useAuthStore((state) => state.user?.role)
    ?.trim()
    .toUpperCase();
  const isManager = role === "MANAGER" || role === "ROLE_MANAGER";
  const isMessagesRoute =
    pathname === "/pos/messages" || pathname === "/pos/messages/";

  const [dismissedId, setDismissedId] = useState<string | null>(null);

  const unreadQuery = useQuery({
    queryKey: [...HOTEL_MESSAGES_KEY, "unread-banner"],
    queryFn: ({ signal }) =>
      getHotelMessages({ unreadOnly: true, page: 0, size: 1 }, signal),
    enabled: isManager && !isMessagesRoute,
    staleTime: 30_000,
    refetchInterval: 60_000,
    refetchOnWindowFocus: true,
  });

  const unreadCount = unreadQuery.data?.unreadCount ?? 0;
  const latest = unreadQuery.data?.items[0];

  if (
    !isManager ||
    isMessagesRoute ||
    unreadCount === 0 ||
    !latest ||
    dismissedId === latest.messageId
  ) {
    return null;
  }

  return (
    <div
      role="status"
      data-testid="platform-message-banner"
      className="mx-4 mt-3 sm:mx-6 rounded-xl border border-[#F3D9A4] bg-[#FEF6E7] px-4 py-2.5 text-[#3B2A1E] shadow-sm flex flex-wrap items-center justify-between gap-3"
    >
      <div className="flex items-center gap-2.5 min-w-0">
        <BellRing
          size={17}
          className="text-[#9A5B13] shrink-0"
          aria-hidden="true"
        />
        <span className="inline-flex items-center px-2 py-0.5 rounded-full border border-[#F3D9A4] bg-[#FFFDF8] text-[10px] font-bold uppercase tracking-wide text-[#9A5B13] shrink-0">
          {latest.category}
        </span>
        <span className="text-xs sm:text-sm font-bold truncate">
          {latest.subject}
        </span>
        {unreadCount > 1 && (
          <span className="text-xs font-semibold text-[#8B5E3C] shrink-0">
            (+{unreadCount - 1} more unread)
          </span>
        )}
      </div>

      <div className="flex items-center gap-2 shrink-0">
        <button
          type="button"
          data-testid="platform-message-banner-view"
          onClick={() => void navigate({ to: "/pos/messages" as "/pos/billing" })}
          className="px-3 py-1 rounded-lg bg-[#5C3D26] hover:bg-[#4A301D] text-white text-xs font-bold transition-colors cursor-pointer"
        >
          View Inbox
        </button>
        <button
          type="button"
          aria-label="Dismiss platform message alert"
          data-testid="platform-message-banner-dismiss"
          onClick={() => setDismissedId(latest.messageId)}
          className="p-1 rounded-lg text-[#7A6A5A] hover:text-[#3B2A1E] hover:bg-[#F3D9A4]/40 transition-colors cursor-pointer"
        >
          <X size={15} aria-hidden="true" />
        </button>
      </div>
    </div>
  );
}
