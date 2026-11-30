import type { ReceiptView } from "../Components/Billing/orderApi";
import type { ProductItem } from "@urqr/types";

export interface Dish extends ProductItem {
  stock?: number;
  lowStockThreshold?: number;
  imageUrl?: string;
  cgstRate?: number;
  sgstRate?: number;
  vatRate?: number;
  discountPercent?: number;
}

export interface CartItem {
  dish: Dish;
  quantity: number;
}

export type PaymentMethod = "Cash" | "UPI" | "Others";

export interface ReceiptData {
  orderId: string;
  /** Present only for a verified backend receipt. */
  backendReceipt?: ReceiptView;
  date: string;
  time: string;
  items: { name: string; price: number; quantity: number }[];
  subtotal: number;
  taxRate: number;
  tax: number;
  total: number;
  paymentMethod: string;
  cashCollected?: number;
  change?: number;
}
