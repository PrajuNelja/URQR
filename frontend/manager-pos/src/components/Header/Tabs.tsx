// src/components/Header/Tabs.tsx
import { useEffect, useRef } from "react";
import type { KeyboardEvent } from "react";
import type { TabsProps } from "./Header.types";
import { tabsConfig } from "./Header.config";

export const Tabs = ({
  items,
  value,
  onChange,
  className = "",
  ariaLabel,
}: TabsProps) => {
  const tabRefs = useRef<Record<string, HTMLButtonElement | null>>({});

  useEffect(() => {
    const activeButton = tabRefs.current[value];
    if (activeButton && typeof activeButton.scrollIntoView === "function") {
      activeButton.scrollIntoView({ block: "nearest", inline: "nearest" });
    }
  }, [value]);

  if (!items || items.length === 0) return null;

  const activeIndex = Math.max(
    0,
    items.findIndex((item) => item.key === value)
  );

  const handleKeyDown = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    if (event.altKey || event.ctrlKey || event.metaKey) return;

    let nextIndex: number | null = null;
    if (event.key === "ArrowRight") {
      nextIndex = (index + 1) % items.length;
    } else if (event.key === "ArrowLeft") {
      nextIndex = (index - 1 + items.length) % items.length;
    } else if (event.key === "Home") {
      nextIndex = 0;
    } else if (event.key === "End") {
      nextIndex = items.length - 1;
    }

    if (nextIndex === null) return;
    event.preventDefault();
    const nextItem = items[nextIndex];
    onChange(nextItem.key);
    tabRefs.current[nextItem.key]?.focus();
  };

  return (
    <div
      className={`${tabsConfig.wrapper} ${className}`.trim()}
      role="tablist"
      aria-label={ariaLabel || undefined}
    >
      {items.map((item, index) => {
        const isActive = item.key === value;
        return (
          <button
            key={item.key}
            ref={(el) => {
              tabRefs.current[item.key] = el;
            }}
            type="button"
            role="tab"
            aria-selected={isActive}
            tabIndex={index === activeIndex ? 0 : -1}
            className={isActive ? tabsConfig.itemActive : tabsConfig.item}
            onClick={() => onChange(item.key)}
            onKeyDown={(event) => handleKeyDown(event, index)}
          >
            {item.label}
          </button>
        );
      })}
    </div>
  );
};

export default Tabs;