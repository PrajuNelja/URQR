package com.nelja.urqr.billing.catalog.item;

import java.util.Locale;
import java.util.regex.Pattern;

/**
 * Classifies menu items as Vegetarian or Non-Vegetarian from category and item names
 * so newly created and existing items filter accurately in POS and Customer Web.
 */
public final class MenuDietaryClassifier {
    private static final Pattern NON_VEG_PATTERN = Pattern.compile(
            "\\b(non[-\\s]?veg|non[-\\s]?vegetarian|chicken|mutton|fish|prawns?|shrimps?|crabs?|lobsters?|salmon|tuna|seafood|calamari|squid|mussels?|pomfret|eggs?|omelets?|omelettes?|meat|beef|pork|lamb|bacon|ham|steaks?|wagyu|ribeye|pepperoni|keema|sausages?|salami|duck|turkey)\\b",
            Pattern.CASE_INSENSITIVE);

    private static final Pattern VEG_EXPLICIT_PATTERN = Pattern.compile(
            "\\b(veg|vegetarian|vegan|jain|paneer|tofu|dal|dosa|idli|vada|roti|naan|kulcha|paratha|beverages?|drinks?|juice|coffee|espresso|latte|cappuccino|tea|chai|lassi|shake|soda|lime|water|desserts?|cakes?|ice\\s*cream|gulab|halwa|sweets?|salads?)\\b",
            Pattern.CASE_INSENSITIVE);

    private MenuDietaryClassifier() { }

    public static boolean isVegetarian(String categoryName, String itemName) {
        String cleanItem = itemName == null ? "" : itemName.trim().toLowerCase(Locale.ROOT);
        String cleanCategory = categoryName == null ? "" : categoryName.trim().toLowerCase(Locale.ROOT);

        if (NON_VEG_PATTERN.matcher(cleanItem).find()) {
            return false;
        }
        if (NON_VEG_PATTERN.matcher(cleanCategory).find()
                && !VEG_EXPLICIT_PATTERN.matcher(cleanItem).find()) {
            return false;
        }
        if (VEG_EXPLICIT_PATTERN.matcher(cleanItem).find()
                || VEG_EXPLICIT_PATTERN.matcher(cleanCategory).find()) {
            return true;
        }
        return true;
    }
}
