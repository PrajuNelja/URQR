import type { ReceiptView } from "../Components/Billing/orderApi";
import type { ProductItem, PublicItemPromoEvaluation } from "@urqr/types";

export interface DishAddonOption {
  id: string;
  name: string;
  priceDelta: number;
  available: boolean;
  sortOrder: number;
}

export interface Dish extends ProductItem {
  available?: boolean;
  stock?: number;
  lowStockThreshold?: number;
  imageUrl?: string;

  // Backend tax rates
  cgstRate?: number;
  sgstRate?: number;
  vatRate?: number;

  // Product discount
  discountPercent?: number;

  // Optional V39 menu item add-ons
  addons?: DishAddonOption[];

  // Feature 3 live promo/combo/schedule evaluation
  promo?: PublicItemPromoEvaluation | null;
}

export interface CartItem {
  dish: Dish;
  quantity: number;
  notes?: string;
  selectedAddons?: Array<DishAddonOption & { count?: number }>;
  comboSelections?: Record<string, string>;
}

export type PaymentMethod = "Cash" | "UPI" | "Card";

export interface ReceiptData {
  orderId: string;
  orderNumber?: string;
  orderType?: "DINE_IN" | "TAKEAWAY";
  chairCode?: string;
  backendReceipt?: ReceiptView;
  settledBy?: string;
  date: string;
  time: string;

  items: {
    name: string;
    price: number;
    quantity: number;
  }[];

  subtotal: number;
  taxRate: number;
  tax: number;
  total: number;
  paymentMethod: string;
  transactionId?: string;
  cashCollected?: number;
  change?: number;
}
