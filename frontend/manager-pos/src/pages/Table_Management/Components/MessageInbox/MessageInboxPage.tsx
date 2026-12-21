import {
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CheckCheck, Clock, MailOpen } from "lucide-react";

import { Button } from "../../../../components/Buttons/Button";
import { VirtualKeyboard } from "../../../../components/Keyboard/VirtualKeyboard";
import { PosLayoutContext } from "../../../../components/Layout/PosLayoutContext";
import {
  HOTEL_MESSAGES_KEY,
  extractHotelMessageError,
  getHotelMessages,
  markHotelMessageRead,
} from "../../../../lib/hotelMessageApi";
import { formatIstDateTime } from "../../Types/Orders";
import type {
  HotelMessageCategory,
  InboxMessage,
} from "../../Types/hotelMessages";

const CATEGORY_META: Record<
  HotelMessageCategory,
  { label: string; badgeClass: string }
> = {
  GENERAL: {
    label: "General",
    badgeClass:
      "bg-[#FAF3E6] text-[#5C3D26] border-[#D5C5AA] dark:bg-[#2E241C] dark:text-[#F5EEE0] dark:border-[#43352A]",
  },
  SUBSCRIPTION: {
    label: "Subscription",
    badgeClass:
      "bg-[#FDF1E1] text-[#9A5513] border-[#EBD2B0] dark:bg-[#332414] dark:text-[#F3D9A4] dark:border-[#8B5E3C]/50",
  },
  FESTIVAL: {
    label: "Festival",
    badgeClass:
      "bg-[#EBF5EC] text-[#2F6B3B] border-[#C5E2C8] dark:bg-[#192B18] dark:text-[#9EE299] dark:border-[#2F5E2D]",
  },
  OFFER: {
    label: "Offer",
    badgeClass:
      "bg-[#F4EFE6] text-[#6E472B] border-[#DACBB2] dark:bg-[#2E241C] dark:text-[#E6D8C8] dark:border-[#6E5B4B]",
  },
};

const PAGE_SIZE = 20;

export function MessageInboxPage() {
  const queryClient = useQueryClient();
  const layoutContext = useContext(PosLayoutContext);
  const setPageHeader = layoutContext?.setPageHeader;

  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [keyboardOpen, setKeyboardOpen] = useState(false);
  const [unreadOnly, setUnreadOnly] = useState(false);
  const [page, setPage] = useState(0);
  const [selectedMessageId, setSelectedMessageId] = useState<string | null>(
    null,
  );

  const headerConfig = useMemo(
    () => ({
      searchText: searchQuery,
      onSearchChange: setSearchQuery,
      searchPlaceholder: "Search notices, offers, or subjects...",
      searchAriaLabel: "Search platform messages",
      searchInputRef,
      isKeyboardOpen: keyboardOpen,
      onToggleKeyboard: () => setKeyboardOpen((open) => !open),
      onClearSearch: () => setSearchQuery(""),
      pathname: "/pos/messages",
    }),
    [searchQuery, keyboardOpen],
  );

  useLayoutEffect(() => {
    if (!setPageHeader) return;
    setPageHeader(headerConfig);
    return () => setPageHeader(null);
  }, [setPageHeader, headerConfig]);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && keyboardOpen) {
        setKeyboardOpen(false);
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [keyboardOpen]);

  const inboxQuery = useQuery({
    queryKey: [...HOTEL_MESSAGES_KEY, unreadOnly, page, PAGE_SIZE],
    queryFn: ({ signal }) =>
      getHotelMessages({ unreadOnly, page, size: PAGE_SIZE }, signal),
  });

  const markReadMutation = useMutation({
    mutationFn: (messageId: string) => markHotelMessageRead(messageId),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: HOTEL_MESSAGES_KEY });
    },
  });

  const markAllReadMutation = useMutation({
    mutationFn: async (unreadIds: string[]) => {
      for (const id of unreadIds) {
        await markHotelMessageRead(id);
      }
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: HOTEL_MESSAGES_KEY });
    },
  });

  const items = useMemo(() => inboxQuery.data?.items ?? [], [inboxQuery.data]);
  const unreadCount = inboxQuery.data?.unreadCount ?? 0;
  const total = inboxQuery.data?.total ?? 0;
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));

  const unreadIdsInPage = useMemo(
    () => items.filter((m) => !m.readAt).map((m) => m.messageId),
    [items],
  );

  const filteredItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return items;
    return items.filter((msg) => {
      const haystack =
        `${msg.subject} ${msg.body} ${msg.category}`.toLowerCase();
      return haystack.includes(q);
    });
  }, [items, searchQuery]);

  const selectedMessage: InboxMessage | null = useMemo(() => {
    if (filteredItems.length === 0) return null;
    if (selectedMessageId) {
      const found = filteredItems.find(
        (m) => m.messageId === selectedMessageId,
      );
      if (found) return found;
    }
    return filteredItems[0];
  }, [filteredItems, selectedMessageId]);

  const handleSelectMessage = (msg: InboxMessage) => {
    setSelectedMessageId(msg.messageId);
    if (!msg.readAt && !markReadMutation.isPending) {
      markReadMutation.mutate(msg.messageId);
    }
  };

  return (
    <div className="min-h-full w-full flex-1 flex flex-col bg-[#F5EEE0] dark:bg-[#19130F] text-[#3B2A1E] dark:text-[#F5EEE0] px-6 py-5">
      <div className="w-full min-w-0 flex-1 flex flex-col gap-5">
        {/* Page Header */}
        <header className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="text-[11.5px] font-bold uppercase tracking-[0.06em] text-[#8B5E3C] mb-1">
              Platform Notices
            </p>
            <h1 className="text-[26px] font-bold tracking-[-0.02em] text-[#3B2A1E] dark:text-[#F5EEE0] leading-[1.2]">
              Message Inbox
            </h1>
          </div>

          <button
            type="button"
            data-testid="messages-mark-all-read-btn"
            disabled={unreadIdsInPage.length === 0 || markAllReadMutation.isPending}
            onClick={() => markAllReadMutation.mutate(unreadIdsInPage)}
            className="h-9 px-3.5 rounded-[8px] border border-[#D5C5AA] dark:border-[#43352A] bg-[#FFFDF8] dark:bg-[#251D17] text-[13px] font-semibold text-[#3B2A1E] dark:text-[#F5EEE0] inline-flex items-center gap-1.5 hover:bg-[#FAF3E6] hover:border-[#8B5E3C] transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
          >
            <CheckCheck size={15} aria-hidden="true" />
            <span>
              {markAllReadMutation.isPending ? "Marking..." : "Mark all read"}
            </span>
          </button>
        </header>

        {/* Body */}
        {inboxQuery.isPending ? (
          <div
            data-testid="messages-loading"
            className="rounded-[14px] border border-[#E4D8C3] bg-[#FFFDF8] min-h-[540px] grid grid-cols-1 md:grid-cols-[390px_minmax(0,1fr)] animate-pulse overflow-hidden"
            role="status"
          >
            <div className="border-r border-[#E4D8C3] p-4 space-y-3">
              <div className="h-9 rounded-lg bg-[#FAF3E6]" />
              <div className="h-20 rounded-lg bg-[#FAF3E6]" />
              <div className="h-20 rounded-lg bg-[#FAF3E6]" />
            </div>
            <div className="p-7 space-y-4">
              <div className="h-6 w-48 rounded bg-[#FAF3E6]" />
              <div className="h-32 rounded-lg bg-[#FAF3E6]" />
            </div>
          </div>
        ) : inboxQuery.isError ? (
          <div
            data-testid="messages-error"
            className="rounded-[14px] border border-[#FCA5A5] bg-[#FFFDF8] p-8 text-center flex flex-col items-center gap-3"
          >
            <p className="text-sm font-semibold text-[#B91C1C]">
              {extractHotelMessageError(inboxQuery.error)}
            </p>
            <Button
              type="button"
              variant="primary"
              size="sm"
              onClick={() => void inboxQuery.refetch()}
            >
              Retry
            </Button>
          </div>
        ) : (
          <section
            aria-label="Platform messages"
            className="bg-[#FFFDF8] dark:bg-[#251D17] border border-[#E4D8C3] dark:border-[#43352A] rounded-[14px] shadow-[0_6px_20px_rgba(59,42,30,0.06),0_1px_3px_rgba(59,42,30,0.04)] grid grid-cols-1 md:grid-cols-[320px_minmax(0,1fr)] lg:grid-cols-[390px_minmax(0,1fr)] min-h-[540px] overflow-hidden"
          >
            {/* Left List Pane */}
            <div className="border-b md:border-b-0 md:border-r border-[#E4D8C3] dark:border-[#43352A] flex flex-col min-w-0 bg-[#FFFDF8] dark:bg-[#251D17] max-h-[360px] md:max-h-none">
              {/* List Toolbar */}
              <div className="px-4 py-3.5 bg-[#FAF3E6] dark:bg-[#2E241C] border-b border-[#E4D8C3] dark:border-[#43352A] flex items-center justify-between">
                <div
                  role="tablist"
                  aria-label="Message read filter"
                  className="inline-flex self-start bg-[#FFFDF8] dark:bg-[#19130F] border border-[#E4D8C3] dark:border-[#43352A] rounded-[9px] p-[3px] gap-0.5"
                >
                  <button
                    type="button"
                    role="tab"
                    data-testid="messages-filter-all"
                    aria-selected={!unreadOnly}
                    aria-pressed={!unreadOnly}
                    onClick={() => {
                      setUnreadOnly(false);
                      setPage(0);
                    }}
                    className={`h-[30px] px-3 rounded-[6px] text-[12.5px] font-semibold tabular-nums transition-colors cursor-pointer ${
                      !unreadOnly
                        ? "bg-[#5C3D26] text-[#FFFDF8]"
                        : "text-[#7A6A5A] hover:text-[#3B2A1E] dark:hover:text-[#F5EEE0]"
                    }`}
                  >
                    All ({total})
                  </button>
                  <button
                    type="button"
                    role="tab"
                    data-testid="messages-filter-unread"
                    aria-selected={unreadOnly}
                    aria-pressed={unreadOnly}
                    onClick={() => {
                      setUnreadOnly(true);
                      setPage(0);
                    }}
                    className={`h-[30px] px-3 rounded-[6px] text-[12.5px] font-semibold tabular-nums transition-colors cursor-pointer ${
                      unreadOnly
                        ? "bg-[#5C3D26] text-[#FFFDF8]"
                        : "text-[#7A6A5A] hover:text-[#3B2A1E] dark:hover:text-[#F5EEE0]"
                    }`}
                  >
                    Unread ({unreadCount})
                  </button>
                </div>
              </div>

              {/* Message List */}
              {filteredItems.length === 0 ? (
                <div
                  data-testid="messages-empty"
                  className="flex-1 flex flex-col items-center justify-center px-6 py-10 text-center gap-2"
                >
                  <MailOpen
                    size={28}
                    className="text-[#8B5E3C]/70"
                    aria-hidden="true"
                  />
                  <p className="text-sm font-bold text-[#3B2A1E] dark:text-[#F5EEE0]">
                    {unreadOnly
                      ? "No unread platform messages."
                      : "No platform messages right now."}
                  </p>
                  <p className="text-xs text-[#7A6A5A] dark:text-[#BFAEA0]">
                    Platform announcements, subscription notices, and offers will appear here.
                  </p>
                </div>
              ) : (
                <div
                  aria-label="Messages list"
                  className="overflow-y-auto flex-1 divide-y divide-[#E4D8C3] dark:divide-[#43352A]"
                >
                  {filteredItems.map((msg) => {
                    const isSelected =
                      selectedMessage?.messageId === msg.messageId;
                    const isUnread = !msg.readAt;
                    const cat = CATEGORY_META[msg.category];

                    return (
                      <button
                        key={msg.messageId}
                        type="button"
                        data-testid={`message-item-${msg.messageId}`}
                        onClick={() => handleSelectMessage(msg)}
                        className={`w-full text-left px-[18px] py-[15px] flex flex-col gap-1.5 transition-colors cursor-pointer ${
                          isSelected
                            ? "bg-[#F8F0E2] dark:bg-[#332414] shadow-[inset_3px_0_0_#5C3D26]"
                            : "hover:bg-[#FCF9F2] dark:hover:bg-[#2E241C]"
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span
                            className={`inline-flex items-center justify-center h-[22px] px-[9px] rounded-full border text-[10.5px] font-bold uppercase tracking-[0.05em] ${cat.badgeClass}`}
                          >
                            {cat.label}
                          </span>
                          <span className="text-[11.5px] font-medium text-[#9A8B7A] tabular-nums whitespace-nowrap">
                            {formatIstDateTime(msg.createdAt)}
                          </span>
                        </div>

                        <div className="flex items-center gap-2 min-w-0">
                          {isUnread && (
                            <span
                              data-testid={`message-unread-dot-${msg.messageId}`}
                              className="w-[7px] h-[7px] rounded-full bg-[#8B5E3C] shrink-0"
                            />
                          )}
                          <p
                            className={`text-[14px] truncate ${
                              isUnread
                                ? "font-bold text-[#3B2A1E] dark:text-[#F5EEE0]"
                                : "font-semibold text-[#3B2A1E] dark:text-[#E6D8C8]"
                            }`}
                          >
                            {msg.subject}
                          </p>
                        </div>

                        <p className="text-[12.5px] text-[#7A6A5A] dark:text-[#BFAEA0] leading-[1.45] line-clamp-2">
                          {msg.body}
                        </p>

                        <div className="mt-0.5 flex items-center justify-between">
                          {isUnread ? (
                            <span className="inline-flex items-center gap-1 text-[11.5px] font-semibold text-[#8B5E3C]">
                              Unread
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 text-[11.5px] font-semibold text-[#2F6B3B]">
                              <CheckCheck size={13} aria-hidden="true" />
                              Read
                            </span>
                          )}
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}

              {totalPages > 1 && (
                <div className="p-3 border-t border-[#E4D8C3] flex items-center justify-between gap-2 bg-[#FAF3E6]/60">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={page === 0}
                    onClick={() => setPage((p) => Math.max(0, p - 1))}
                  >
                    Previous
                  </Button>
                  <span className="text-xs font-semibold text-[#7A6A5A]">
                    Page {page + 1} of {totalPages}
                  </span>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={page + 1 >= totalPages}
                    onClick={() => setPage((p) => p + 1)}
                  >
                    Next
                  </Button>
                </div>
              )}
            </div>

            {/* Right Reading Pane */}
            {selectedMessage ? (
              <article
                data-testid="message-detail-panel"
                className="flex flex-col min-w-0 bg-[#FFFDF8] dark:bg-[#251D17]"
              >
                <div className="px-7 pt-[22px] pb-[18px] border-b border-[#E4D8C3] dark:border-[#43352A] flex flex-col gap-2.5">
                  <div className="flex items-center justify-between gap-3 flex-wrap">
                    <span
                      className={`inline-flex items-center justify-center h-[22px] px-[9px] rounded-full border text-[10.5px] font-bold uppercase tracking-[0.05em] ${
                        CATEGORY_META[selectedMessage.category].badgeClass
                      }`}
                    >
                      {CATEGORY_META[selectedMessage.category].label}
                    </span>

                    <div className="flex items-center gap-2.5">
                      {!selectedMessage.readAt ? (
                        <>
                          <span className="text-[12px] font-semibold text-[#8B5E3C]">
                            Unread
                          </span>
                          <Button
                            type="button"
                            variant="primary"
                            size="sm"
                            data-testid="message-mark-read-btn"
                            isLoading={markReadMutation.isPending}
                            onClick={() =>
                              markReadMutation.mutate(selectedMessage.messageId)
                            }
                            className="!bg-[#2F6B3B] hover:!bg-[#24522E]"
                          >
                            Mark as Read
                          </Button>
                        </>
                      ) : (
                        <span className="inline-flex items-center gap-1.5 text-[12px] font-semibold text-[#2F6B3B] tabular-nums">
                          <CheckCheck size={14} aria-hidden="true" />
                          Read · {formatIstDateTime(selectedMessage.readAt)}
                        </span>
                      )}
                    </div>
                  </div>

                  <h2 className="text-[20px] font-bold tracking-[-0.015em] text-[#3B2A1E] dark:text-[#F5EEE0] leading-[1.3]">
                    {selectedMessage.subject}
                  </h2>

                  <div className="flex items-center gap-2 flex-wrap text-[12.5px] text-[#7A6A5A] tabular-nums">
                    <span>
                      From{" "}
                      <strong className="text-[#3B2A1E] dark:text-[#F5EEE0] font-semibold">
                        Platform Admin
                      </strong>
                    </span>
                    <span>•</span>
                    <span>{formatIstDateTime(selectedMessage.createdAt)}</span>
                  </div>
                </div>

                <div className="px-7 py-6 flex-1 text-[14.5px] leading-[1.65] text-[#3B2A1E] dark:text-[#F5EEE0] max-w-[68ch] whitespace-pre-line">
                  {selectedMessage.body}
                </div>

                <div className="bg-[#FAF3E6] dark:bg-[#2E241C] border-t border-[#E4D8C3] dark:border-[#43352A] px-7 py-3.5 flex items-center justify-between gap-3 flex-wrap">
                  <span className="inline-flex items-center gap-1.5 text-[12.5px] font-medium text-[#7A6A5A] tabular-nums">
                    <Clock size={14} aria-hidden="true" />
                    Valid until: {formatIstDateTime(selectedMessage.validUntil)}
                  </span>
                  {selectedMessage.renewBy && (
                    <span className="inline-flex items-center gap-1.5 text-[12.5px] font-semibold text-[#9A5513] tabular-nums">
                      Renew by: {formatIstDateTime(selectedMessage.renewBy)}
                    </span>
                  )}
                </div>
              </article>
            ) : (
              <div className="flex-1 flex flex-col items-center justify-center p-10 text-center text-[#7A6A5A] gap-2">
                <strong className="text-[15px] text-[#3B2A1E] dark:text-[#F5EEE0]">
                  No message selected
                </strong>
                <p className="text-xs">
                  Select a notice on the left to read its full details.
                </p>
              </div>
            )}
          </section>
        )}
      </div>

      {keyboardOpen && (
        <div
          className="fixed inset-x-0 bottom-0 z-40"
          role="region"
          aria-label="Message inbox touch keyboard"
        >
          <VirtualKeyboard
            isOpen={keyboardOpen}
            onKeyPress={(key) => setSearchQuery((prev) => prev + key)}
            onBackspace={() => setSearchQuery((prev) => prev.slice(0, -1))}
            onClear={() => setSearchQuery("")}
            onEnter={() => setKeyboardOpen(false)}
          />
        </div>
      )}
    </div>
  );
}

export default MessageInboxPage;
