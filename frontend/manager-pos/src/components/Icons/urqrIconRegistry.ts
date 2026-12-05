import {
  CardPaymentIcon,
  CashPayIcon,
  CashTenderIcon,
  CentrifugoConnectedIcon,
  CloudSyncActiveIcon,
  OfflineBufferedIcon,
  PrinterReadyIcon,
  PrintLastIcon,
  QuickSearchIcon,
  UpiQrIcon,
  VoidCartIcon,
} from './UrqrPosIcons';

export const URQR_POS_ICONS = {
  "urqr-payment-cash": CashTenderIcon,
  "urqr-payment-card": CardPaymentIcon,
  "urqr-payment-upi-qr": UpiQrIcon,
  "urqr-status-cloud-sync": CloudSyncActiveIcon,
  "urqr-status-offline-buffered": OfflineBufferedIcon,
  "urqr-status-centrifugo-connected": CentrifugoConnectedIcon,
  "urqr-status-printer-ready": PrinterReadyIcon,
  "urqr-action-quick-search": QuickSearchIcon,
  "urqr-action-cash-pay": CashPayIcon,
  "urqr-action-print-last": PrintLastIcon,
  "urqr-action-void-cart": VoidCartIcon,
} as const;

export type UrqrPosIconId = keyof typeof URQR_POS_ICONS;
