import type { SubscriptionBillingCycle, SubscriptionTier } from '../types/domain';

export type GhanaPaymentChannel = 'mobile_money' | 'card' | 'bank_transfer' | 'voucher';

export interface PaymentCheckoutRequest {
  accountId: string;
  email: string;
  tier: SubscriptionTier;
  billingCycle: SubscriptionBillingCycle;
  currency: string;
  amount: number;
  channel: GhanaPaymentChannel;
}

export interface PaymentCheckoutResult {
  initiated: boolean;
  reference: string | null;
  checkoutUrl: string | null;
  status: 'unconfigured' | 'pending' | 'failed';
  message: string;
}

export interface PaymentVerificationResult {
  verified: boolean;
  reference: string;
  providerTransactionId: string | null;
  paidAmount: number | null;
  currency: string;
  message: string;
}

/**
 * Payment-provider abstraction allowing verified Ghanaian PSPs (e.g., Paystack Ghana, Hubtel)
 * to plug in via server-side verification without client-side secrets or UI rewrites.
 */
export interface PaymentProviderAdapter {
  readonly providerId: string;
  readonly displayName: string;
  readonly isConfigured: boolean;
  listSupportedChannels(): GhanaPaymentChannel[];
  initiateCheckout(request: PaymentCheckoutRequest): Promise<PaymentCheckoutResult>;
  verifyTransaction(reference: string): Promise<PaymentVerificationResult>;
}

/**
 * Default safe adapter used until verified Ghanaian PSP merchant credentials are provisioned.
 * Explicitly refuses live charges rather than faking production transactions.
 */
export class UnconfiguredGhanaPaymentProvider implements PaymentProviderAdapter {
  readonly providerId = 'unconfigured_ghana_psp';
  readonly displayName = 'Ghana Payment Gateway (Not Yet Provisioned)';
  readonly isConfigured = false;

  listSupportedChannels(): GhanaPaymentChannel[] {
    return ['mobile_money', 'card', 'bank_transfer'];
  }

  async initiateCheckout(_request: PaymentCheckoutRequest): Promise<PaymentCheckoutResult> {
    return {
      initiated: false,
      reference: null,
      checkoutUrl: null,
      status: 'unconfigured',
      message:
        'Live payment processing is not activated yet. Configure a verified Ghanaian payment provider on your backend before accepting real charges.',
    };
  }

  async verifyTransaction(reference: string): Promise<PaymentVerificationResult> {
    return {
      verified: false,
      reference,
      providerTransactionId: null,
      paidAmount: null,
      currency: 'GHS',
      message:
        'Payment verification failed because no verified Ghanaian payment provider is configured.',
    };
  }
}

export const defaultPaymentProvider: PaymentProviderAdapter =
  new UnconfiguredGhanaPaymentProvider();
