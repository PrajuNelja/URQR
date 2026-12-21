import { useState } from "react";
import { UtensilsCrossed } from "lucide-react";

interface MenuItemImageProps {
  name: string;
  imageUrl?: string | null;
  alt?: string;
  className?: string;
  loading?: "eager" | "lazy";
}

function resolveFallbackImage(name: string): string {
  const lower = name.toLowerCase();
  if (/\b(coffee|espresso|tea|chai|latte|cooler|juice|drink|beverage|mojito|soda|lemonade|mocktail)\b/.test(lower)) {
    return "/images/dishes/beverage.webp";
  }
  if (/\b(tart|cake|dessert|gulab|sweet|brownie|ice\s*cream|lava|tiramisu)\b/.test(lower)) {
    return "/images/dishes/dessert.webp";
  }
  if (/\b(pizza|flatbread|dosa|bruschetta|toast|naan|roti)\b/.test(lower)) {
    return "/images/dishes/flatbread.webp";
  }
  if (/\b(fish|sea\s*bass|calamari|prawn|seafood|crab|salmon|lobster|shrimp|tuna)\b/.test(lower)) {
    return "/images/dishes/seafood.webp";
  }
  if (/\b(paneer|starter|soup|tikka|kebab|salad|idli|65)\b/.test(lower)) {
    return "/images/dishes/starter.webp";
  }
  return "/images/dishes/main.webp";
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
  const [failure, setFailure] = useState<{
    sourceKey: string;
    kind: "custom" | "fallback";
  } | null>(null);
  const customImageFailed =
    failure?.sourceKey === sourceKey && failure.kind === "custom";
  const fallbackImageFailed =
    failure?.sourceKey === sourceKey && failure.kind === "fallback";
  const useCustomImage = Boolean(customImage) && !customImageFailed;
  const src = useCustomImage ? customImage! : resolveFallbackImage(name);

  if (!useCustomImage && fallbackImageFailed) {
    return (
      <span
        className={`inline-flex items-center justify-center bg-[#F4EBDA] text-[#8B5E3C] ${className ?? ""}`}
        role="img"
        aria-label={alt}
      >
        <UtensilsCrossed aria-hidden="true" />
      </span>
    );
  }

  return (
    <img
      src={src}
      alt={alt}
      loading={loading}
      decoding="async"
      className={className}
      onError={() => {
        setFailure({
          sourceKey,
          kind: useCustomImage ? "custom" : "fallback",
        });
      }}
    />
  );
}
