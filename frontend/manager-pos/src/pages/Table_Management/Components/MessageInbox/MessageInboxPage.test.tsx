// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { PosLayoutContext } from "../../../../components/Layout/PosLayoutContext";
import * as hotelMessageApi from "../../../../lib/hotelMessageApi";
import { MessageInboxPage } from "./MessageInboxPage";

function renderMessageInbox() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  const layoutValue = {
    setPageHeader: vi.fn(),
    sidebarCollapsed: false,
    setSidebarCollapsed: vi.fn(),
  };

  return render(
    <QueryClientProvider client={queryClient}>
      <PosLayoutContext.Provider value={layoutValue}>
        <MessageInboxPage />
      </PosLayoutContext.Provider>
    </QueryClientProvider>,
  );
}

describe("MessageInboxPage", () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it("renders platform messages, marks unread message as read on click, and supports unread filter", async () => {
    const getSpy = vi
      .spyOn(hotelMessageApi, "getHotelMessages")
      .mockResolvedValue({
        items: [
          {
            messageId: "11111111-1111-1111-1111-111111111111",
            subject: "Diwali Festival Offer",
            body: "Zero platform commission this weekend.",
            category: "OFFER",
            createdAt: "2026-12-18T05:00:00Z",
            validUntil: "2026-12-25T23:59:59Z",
            renewBy: null,
            readAt: null,
          },
          {
            messageId: "22222222-2222-2222-2222-222222222222",
            subject: "Subscription Renewal Notice",
            body: "Please renew your annual plan.",
            category: "SUBSCRIPTION",
            createdAt: "2026-12-17T05:00:00Z",
            validUntil: "2026-12-31T23:59:59Z",
            renewBy: "2026-12-28T23:59:59Z",
            readAt: "2026-12-17T06:00:00Z",
          },
        ],
        page: 0,
        size: 20,
        total: 2,
        unreadCount: 1,
      });

    const markSpy = vi
      .spyOn(hotelMessageApi, "markHotelMessageRead")
      .mockResolvedValue({
        messageId: "11111111-1111-1111-1111-111111111111",
        readAt: "2026-12-18T10:00:00Z",
      });

    renderMessageInbox();

    await waitFor(() => {
      expect(screen.getAllByText("Diwali Festival Offer").length).toBeGreaterThan(0);
    });
    expect(screen.getByTestId("messages-filter-all").textContent).toContain("All (2)");
    expect(screen.getByTestId("messages-filter-unread").textContent).toContain("Unread (1)");
    expect(screen.getByTestId("message-detail-panel").textContent).toContain(
      "Zero platform commission this weekend.",
    );

    fireEvent.click(
      screen.getByTestId("message-item-11111111-1111-1111-1111-111111111111"),
    );

    await waitFor(() => {
      expect(markSpy).toHaveBeenCalledWith(
        "11111111-1111-1111-1111-111111111111",
      );
    });

    fireEvent.click(screen.getByTestId("messages-filter-unread"));
    await waitFor(() => {
      expect(getSpy).toHaveBeenCalledWith(
        { unreadOnly: true, page: 0, size: 20 },
        expect.any(AbortSignal),
      );
    });
  });

  it("renders empty state when there are no messages", async () => {
    vi.spyOn(hotelMessageApi, "getHotelMessages").mockResolvedValue({
      items: [],
      page: 0,
      size: 20,
      total: 0,
      unreadCount: 0,
    });

    renderMessageInbox();

    await waitFor(() => {
      expect(screen.getByTestId("messages-empty")).toBeTruthy();
    });
    expect(screen.getByTestId("messages-empty").textContent).toContain(
      "No platform messages right now.",
    );
  });
});
