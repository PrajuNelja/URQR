import { useState } from "react";
import { Image as ImageIcon } from "lucide-react";

export interface StitchDishThumbProps {
  name: string;
  veg?: boolean;
  className?: string;
  size?: "sm" | "md" | "hero";
  imageUrl?: string | null;
}

/**
 * Displays the uploaded menu-item image, or a themed image icon when one is
 * missing or cannot be loaded.
 */
export function StitchDishThumb({
  name,
  className = "",
  size = "md",
  imageUrl,
}: StitchDishThumbProps) {
  const customImage = imageUrl?.trim();
  const sourceKey = customImage ?? "";
  const [failedSourceKey, setFailedSourceKey] = useState<string | null>(null);

  const intrinsicWidth = size === "sm" ? 48 : 720;
  const intrinsicHeight = size === "sm" ? 48 : 480;

  if (!customImage || failedSourceKey === sourceKey) {
    return (
      <span
        role="img"
        aria-label={`${name} image unavailable`}
        className={`grid place-items-center overflow-hidden bg-[var(--urqr-surface-high)] text-[var(--urqr-text-muted)] ${className}`}
      >
        <ImageIcon
          className={size === "sm" ? "h-4 w-4 opacity-75" : "h-8 w-8 opacity-75"}
          aria-hidden="true"
        />
      </span>
    );
  }

  return (
    <img
      src={customImage}
      alt={name}
      width={intrinsicWidth}
      height={intrinsicHeight}
      loading={size === "hero" ? "eager" : "lazy"}
      decoding="async"
      onError={() => setFailedSourceKey(sourceKey)}
      style={{ objectFit: "fill", objectPosition: "center" }}
      className={`block object-contain object-center ${className}`}
    />
  );
}
