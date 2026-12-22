import { useState } from "react";
import { Image as ImageIcon } from "lucide-react";

interface MenuItemImageProps {
  name: string;
  imageUrl?: string | null;
  alt?: string;
  className?: string;
  loading?: "eager" | "lazy";
}

export function MenuItemImage({
  name,
  imageUrl,
  alt = name,
  className,
  loading = "lazy",
}: MenuItemImageProps) {
  const customImage = imageUrl?.trim();
  const sourceKey = JSON.stringify([name, customImage ?? null]);
  const [failedSourceKey, setFailedSourceKey] = useState<string | null>(null);

  if (!customImage || failedSourceKey === sourceKey) {
    return (
      <span
        role="img"
        aria-label={`${alt} image unavailable`}
        className={["menu-item-image-placeholder", className].filter(Boolean).join(" ")}
      >
        <ImageIcon className="menu-item-image-placeholder__icon" aria-hidden="true" />
      </span>
    );
  }

  return (
    <img
      src={customImage}
      alt={alt}
      loading={loading}
      decoding="async"
      className={className}
      style={{ objectFit: "fill", objectPosition: "center" }}
      onError={() => setFailedSourceKey(sourceKey)}
    />
  );
}
