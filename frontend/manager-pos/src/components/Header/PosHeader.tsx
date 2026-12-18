
import {
  useCallback,
  useEffect,
  useRef,
} from "react";

import type { RefObject } from "react";

import { PosIcon } from "../Icons/PosIcon";
import { Header } from "./Header";
import { IconButton } from "../Buttons/IconButton";
import { Logo } from "../Logo/Logo";
import { SearchInput } from "../InputField/SearchInput";
import { NetworkStatusPill } from "./NetworkStatusPill";
import { CurrentDatePill } from "./CurrentDatePill";
import { CentrifugoStatusPill } from "./CentrifugoStatusPill";
import { PwaInstallPill } from "./PwaInstallPill";
import { PrintLastIcon } from "../Icons/UrqrPosIcons";
import { useHotelProfile } from "../../lib/useHotelProfile";

import "../../Styles/PosNavigation.css";

export interface PosHeaderProps {
  searchText: string;
  onSearchChange: (value: string) => void;
  searchPlaceholder?: string;
  searchAriaLabel?: string;

  searchInputRef: RefObject<HTMLInputElement | null>;

  onMenuClick: () => void;
  menuOpen: boolean;

  // Virtual keyboard
  isKeyboardOpen: boolean;
  onToggleKeyboard: () => void;
  onClearSearch: () => void;

  // Existing page compatibility
  isSkeletonPreview?: boolean;
  onToggleSkeleton?: () => void;

  isDark?: boolean;
  onToggleTheme?: () => void;
  pathname?: string;
  onReprintLastReceipt?: () => void;
  canReprintLastReceipt?: boolean;
}

const POS_PAGE_TITLES: Record<string, string> = {
  "/pos/billing": "Billing",
  "/pos/dashboard": "Dashboard",
  "/pos/menu": "Menu Management",
  "/pos/staff": "Staff Management",
};

function getPosPageTitle(pathname?: string): string {
  const raw =
    pathname ??
    (typeof window !== "undefined" ? window.location.pathname : "");
  const normalized = raw.replace(/\/+$/, "") || "/";
  return POS_PAGE_TITLES[normalized] ?? "";
}

export function PosHeader({
  searchText,
  onSearchChange,
  searchPlaceholder = "Search items",
  searchAriaLabel = "Search catalog products",
  searchInputRef,
  onMenuClick,
  menuOpen,
  isKeyboardOpen,
  onToggleKeyboard,
  onClearSearch,
  pathname,
  onReprintLastReceipt,
  canReprintLastReceipt = false,
}: PosHeaderProps) {
  const pageTitle = getPosPageTitle(pathname);
  const showReprintPill = pageTitle === "Billing" || Boolean(onReprintLastReceipt);

  const headerRef = useRef<HTMLElement>(null);

  // ==========================================
  // FIXED HEADER HEIGHT
  // ==========================================

  useEffect(() => {
    const header = headerRef.current;

    const shell =
      header?.closest<HTMLElement>(
        ".dashboard-shell"
      );

    if (!header || !shell) return;

    const applyHeight = (height: number) => {
      if (height > 0) {
        shell.style.setProperty("--pos-header-height", `${height}px`);
      }
    };

    if (typeof ResizeObserver !== "undefined") {
      const observer = new ResizeObserver((entries) => {
        const entry = entries[0];
        if (!entry) return;
        const height =
          entry.borderBoxSize?.[0]?.blockSize ?? entry.contentRect.height;
        applyHeight(height);
      });

      observer.observe(header);

      return () => {
        observer.disconnect();
        shell.style.removeProperty("--pos-header-height");
      };
    }

    const frameId = requestAnimationFrame(() => {
      applyHeight(header.getBoundingClientRect().height);
    });

    return () => {
      cancelAnimationFrame(frameId);
      shell.style.removeProperty("--pos-header-height");
    };
  }, []);

  // ==========================================
  // CHECK ACTIVE MODAL
  // ==========================================

  const hasActiveModal = useCallback(() => {
    return Boolean(
      document.querySelector(
        '[aria-modal="true"]:not([data-state="closed"])'
      )
    );
  }, []);

  // ==========================================
  // FOCUS SEARCH INPUT
  // ==========================================

  const focusSearch = useCallback(() => {
    const input =
      searchInputRef.current ??
      document.querySelector<HTMLInputElement>(
        "#billing-search-input"
      );

    input?.focus({
      preventScroll: true,
    });
  }, [searchInputRef]);

  // ==========================================
  // F2 SHORTCUT - ONLY FOCUS SEARCH
  // ==========================================

  useEffect(() => {
    const handleF2 = (
      event: KeyboardEvent
    ) => {
      if (
        event.key !== "F2" ||
        event.ctrlKey ||
        event.altKey ||
        event.metaKey ||
        event.repeat
      ) {
        return;
      }

      if (hasActiveModal()) return;

      event.preventDefault();
      event.stopPropagation();

      // Only focus the search input.
      // Do not open the virtual keyboard.

      focusSearch();
    };

    window.addEventListener(
      "keydown",
      handleF2,
      true
    );

    return () => {
      window.removeEventListener(
        "keydown",
        handleF2,
        true
      );
    };
  }, [focusSearch, hasActiveModal]);

  // ==========================================
  // TOUCH SEARCH INPUT
  // ==========================================

  const handleSearchPointerDown = (
    event: React.PointerEvent<HTMLDivElement>
  ) => {
    if (hasActiveModal()) return;

    const target = event.target;

    // Only trigger when interacting with
    // the actual search input.

    if (!(target instanceof HTMLInputElement)) {
      return;
    }

    const isTouchInteraction =
      event.pointerType === "touch" ||
      event.pointerType === "pen";

    const isTouchOrientedDevice =
      window.matchMedia(
        "(pointer: coarse) and (hover: none)"
      ).matches;

    // Open keyboard for touch interaction.
    // Never close an already opened keyboard.

    if (
      (isTouchInteraction || isTouchOrientedDevice) &&
      !isKeyboardOpen
    ) {
      onToggleKeyboard();
    }
  };

  // ==========================================
  // MANUAL KEYBOARD BUTTON
  // ==========================================

  const handleKeyboardButton = () => {
    if (hasActiveModal()) return;

    onToggleKeyboard();

    focusSearch();
  };

  // ==========================================
  // CLEAR SEARCH
  // ==========================================

  const handleClearSearch = () => {
    onClearSearch();

    focusSearch();
  };

  // ==========================================
  // HOTEL PROFILE
  // ==========================================

  const { hotelName } = useHotelProfile();

  // ==========================================
  // HEADER UI
  // ==========================================

  return (
    <Header
      headerRef={headerRef}
      variant="billing"
      title={hotelName}
      titleClassName="sr-only"
      className="urqr-billing-header"

      logo={
        <div className="flex items-center gap-2 -ml-2 sm:-ml-1">

          <IconButton
            label="Toggle navigation"
            title="Toggle navigation (Alt+S)"
            aria-keyshortcuts="Alt+S"

            icon={
              <PosIcon
                name="menu"
                size={20}
              />
            }

            variant="ghost"
            size="md"

            className="urqr-billing-menu-button !h-10 !w-10 rounded-lg text-text hover:bg-surface-alt transition-colors"

            aria-expanded={menuOpen}
            aria-controls="pos-sidebar"

            onClick={onMenuClick}
          />

          <Logo
            size="md"
            variant="solid"
            showText={true}
            label={hotelName}
            subLabel={pageTitle}
            className="urqr-billing-brand-logo"
          />

        </div>
      }

      center={
        <div
          className="urqr-billing-search flex w-full max-w-[600px] mx-auto min-w-0 items-center gap-2"
          style={{ marginInline: "auto" }}
        >

          <div
            className="min-w-0 flex-1"
            onPointerDown={handleSearchPointerDown}
          >

            <SearchInput
              id="billing-search-input"

              ref={searchInputRef}

              value={searchText}

              onChange={(event) =>
                onSearchChange(event.target.value)
              }

              onClear={handleClearSearch}

              placeholder={searchPlaceholder}

              shortcutHint="F2"

              aria-label={searchAriaLabel}

              fieldSize="sm"

              inputMode="none"

              autoComplete="off"
            />

          </div>

          {/* Manual virtual keyboard button */}

          <IconButton
            label={
              isKeyboardOpen
                ? "Hide touch keyboard"
                : "Open touch keyboard"
            }
            title={
              isKeyboardOpen
                ? "Hide touch keyboard (Alt+K)"
                : "Open touch keyboard (Alt+K)"
            }
            aria-keyshortcuts="Alt+K"

            icon={
              <PosIcon
                name="keyboard"
                size={20}
                aria-hidden="true"
              />
            }

            variant={
              isKeyboardOpen
                ? "primary"
                : "outline"
            }

            size="md"

            className="shrink-0 !h-10 !w-10"

            aria-pressed={isKeyboardOpen}

            onClick={handleKeyboardButton}
          />

        </div>
      }

      actions={
        <div className="urqr-billing-header-actions flex items-center gap-2">
          {showReprintPill && (
            <button
              type="button"
              data-testid="pos-reprint-f9-pill"
              onClick={onReprintLastReceipt}
              disabled={!onReprintLastReceipt || !canReprintLastReceipt}
              aria-label="Reprint last receipt (F9)"
              aria-keyshortcuts="F9"
              title="Reprint last receipt (F9)"
              className="hidden md:inline-flex h-[34px] items-center gap-1.5 rounded-full border border-border bg-surface-alt px-2.5 text-xs font-medium text-text transition-colors hover:bg-border/30 disabled:opacity-55 disabled:cursor-not-allowed cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
            >
              <PrintLastIcon size={15} strokeWidth={1.75} aria-hidden="true" />
              <span>Reprint</span>
              <kbd className="rounded border border-border bg-surface px-1.5 py-0.5 font-mono text-[10px] font-semibold text-text-secondary">
                F9
              </kbd>
            </button>
          )}

          <CentrifugoStatusPill />

          <NetworkStatusPill />

          <CurrentDatePill />

          <PwaInstallPill />
        </div>
      }
    />
  );
}

export default PosHeader;
