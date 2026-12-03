import type { Dayjs } from 'dayjs';

export type VerificationWorkbenchInitialContext = {
  direction: 'RECEIVABLE' | 'PAYABLE';
  settlementPartyId: string;
  settlementPartyName?: string;
  currency: string;
  initialBills?: API.FinanceBill[];
  initialCashflows?: API.FinanceCashflow[];
};

export const SHORTFALL_ID = 'new-shortfall-cashflow';
export type ShortfallDraft = {
  amount: string;
  exchangeRate: string;
  transactionDate: Dayjs;
  ourAccount: string;
  counterpartyAccount: string;
  paymentMethod: string;
  bankReferenceNo: string;
};

export type VerificationScope = {
  direction: 'RECEIVABLE' | 'PAYABLE';
  settlementPartyId?: string;
  currency: string;
  verificationDate: Dayjs;
  note?: string;
};
