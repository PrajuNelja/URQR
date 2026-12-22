import { useState } from "react";
import { Image as ImageIcon } from "lucide-react";

interface MenuItemImageProps {
  name: string;
  imageUrl?: string | null;
  className?: string;
}

export function MenuItemImage({ name, imageUrl, className }: MenuItemImageProps) {
  const customImage = imageUrl?.trim();
  const sourceKey = JSON.stringify([name, customImage ?? null]);
  const [failedSourceKey, setFailedSourceKey] = useState<string | null>(null);

  if (!customImage || failedSourceKey === sourceKey) {
    return (
      <span
        role="img"
        aria-label={`${name} image unavailable`}
        className={`kds-item-image-placeholder ${className ?? ""}`}
      >
        <ImageIcon aria-hidden="true" />
      </span>
    );
  }

  return (
    <img
      src={customImage}
      alt={name}
      loading="lazy"
      decoding="async"
      className={className}
      style={{ objectFit: "fill", objectPosition: "center" }}
      onError={() => setFailedSourceKey(sourceKey)}
    />
  );
}
