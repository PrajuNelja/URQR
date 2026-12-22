import { useState } from "react";
import { Coffee, Cookie, Flame, Pizza, Salad, Soup, UtensilsCrossed } from "lucide-react";

export interface StitchDishThumbProps {
  name: string;
  veg?: boolean;
  className?: string;
  size?: "sm" | "md" | "hero";
  imageUrl?: string | null;
}

function resolveLocalDishPhoto(name: string, size: "sm" | "md" | "hero"): string {
  if (size === "hero") {
    return "/images/dishes/main.webp";
  }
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

function resolveFallbackMotif(name: string) {
  const lower = name.toLowerCase();
  if (/\b(coffee|espresso|tea|chai|latte|cooler|juice|drink|beverage|mojito|soda)\b/.test(lower)) {
    return { Icon: Coffee, accent: "#6F4E37", bg: "#EFE5D3" };
  }
  if (/\b(soup|broth|rasam)\b/.test(lower)) {
    return { Icon: Soup, accent: "#B45309", bg: "#FDF1E1" };
  }
  if (/\b(pizza|flatbread|bruschetta|toast|naan)\b/.test(lower)) {
    return { Icon: Pizza, accent: "#9A3412", bg: "#FCECE3" };
  }
  if (/\b(tart|cake|dessert|gulab|sweet|brownie|ice\s*cream)\b/.test(lower)) {
    return { Icon: Cookie, accent: "#7C2D12", bg: "#FAF0E6" };
  }
  if (/\b(biryani|curry|tandoor|paneer|chicken|masala|grill|grilled|roast|salmon|steak)\b/.test(lower)) {
    return { Icon: Flame, accent: "#8B5E3C", bg: "#F4EBDA" };
  }
  if (/\b(salad|dosa|idli|veg|herb|garden)\b/.test(lower)) {
    return { Icon: Salad, accent: "#3F6B3A", bg: "#EEF3E8" };
  }
  return { Icon: UtensilsCrossed, accent: "#8B5E3C", bg: "#F4EBDA" };
}

/**
 * Displays Stitch culinary photography from local /public/images/dishes assets
 * matching menu/cart/tracking/welcome HTML designs with zero-dependency SVG fallback.
 */
export function StitchDishThumb({
  name,
  veg = true,
  className = "",
  size = "md",
  imageUrl,
}: StitchDishThumbProps) {
  const customImage = imageUrl?.trim();
  const sourceKey = JSON.stringify([name, size, customImage ?? null]);
  const [failedSourceKey, setFailedSourceKey] = useState<string | null>(null);
  const imgFailed = failedSourceKey === sourceKey;
  const src = customImage || resolveLocalDishPhoto(name, size);
  const { Icon, accent, bg } = resolveFallbackMotif(name);

  const intrinsicWidth = size === "sm" ? 48 : 720;
  const intrinsicHeight = size === "sm" ? 48 : 480;

  if (!imgFailed) {
    return (
      <img
        src={src}
        alt={name}
        width={intrinsicWidth}
        height={intrinsicHeight}
        loading={size === "hero" ? "eager" : "lazy"}
        decoding="async"
        onError={() => setFailedSourceKey(sourceKey)}
        className={`block object-cover object-center ${className}`}
      />
    );
  }

  return (
    <div
      style={{ backgroundColor: bg }}
      className={`relative flex items-center justify-center overflow-hidden ${className}`}
    >
      <Icon
        style={{ color: accent }}
        className={size === "sm" ? "h-5 w-5" : size === "hero" ? "h-12 w-12" : "h-8 w-8"}
        strokeWidth={1.8}
        aria-hidden="true"
      />
      {size !== "hero" ? (
        <span
          aria-hidden="true"
          className={`absolute bottom-1 right-1 h-2 w-2 rounded-full border border-white ${
            veg ? "bg-[var(--urqr-veg)]" : "bg-[var(--urqr-nonveg)]"
          }`}
        />
      ) : null}
    </div>
  );
}
