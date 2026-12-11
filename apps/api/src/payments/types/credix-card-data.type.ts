export interface CredixCardData {
  cardNumber: string;
  expiration: string;
  cvv: string;
  amountMinor: number;
  currency: '188' | '840';
  quota: number;
  cashUser: string;
}
