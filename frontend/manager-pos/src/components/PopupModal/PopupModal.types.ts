// src/components/PopupModal/PopupModal.types.ts
import type { ReactNode } from "react";

export type PopupModalSize = "sm" | "md" | "lg" | "xl";

export interface PopupModalProps {
  isOpen: boolean;
  onClose: () => void;
  title?: string;
  headerMeta?: ReactNode;
  children?: ReactNode;
  footer?: ReactNode;
  confirmText?: string;
  cancelText?: string;
  onConfirm?: () => void;
  onCancel?: () => void;
  isDanger?: boolean;
  isLoading?: boolean;
  size?: PopupModalSize;
  closeOnBackdrop?: boolean;
  closeOnEscape?: boolean;
  className?: string;
  backdropClassName?: string;
  hideCloseButton?: boolean;
}

export interface ReceiptItem {
  name: string;
  price: number;
  quantity: number;
}

export interface ReceiptProps {
  business: {
    name: string;
    address?: string;
    phone?: string;
    email?: string;
    gstin?: string;
    receiptHeader?: string;
    receiptFooter?: string;
  };
  orderId: string;
  billNumber?: string;
  receiptNumber?: string;
  orderNumbers?: string[];
  date: string;
  time: string;
  items: ReceiptItem[];
  subtotal: number;
  discount?: number;
  taxRate: number;
  tax: number;
  cgstAmount?: number;
  sgstAmount?: number;
  vatAmount?: number;
  total: number;
  paymentMethod: string;
  paymentStatusLabel?: string;
  settledBy?: string;
  transactionId?: string;
  cashCollected?: number;
  change?: number;
  status?: string;
  orderTypeLabel?: string;
  chairCode?: string;
  isReprint?: boolean;
  reprintedAt?: string;
  currency?: string;
  className?: string;
  paidAmount?: number;
  balanceDue?: number;
  paidSharesSummary?: Array<{ label: string; method: string; amount: number }>;
}