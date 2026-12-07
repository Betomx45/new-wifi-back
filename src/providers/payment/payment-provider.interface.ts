export interface IPaymentProvider {
  processPayment(
    amount: number,
    reference: string,
  ): Promise<{ status: 'approved' | 'rejected' | 'pending'; message: string }>;
  getPaymentStatus(reference: string): Promise<{ status: string }>;
}
