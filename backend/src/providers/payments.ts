import { randomUUID } from 'node:crypto';
import { sign, signatureMatches } from '../lib/security.ts';

export interface Charge { paymentId: string; amountMinor: number; currency: string; description: string }
export interface PaymentEvent { eventId: string; kind: 'succeeded' | 'failed'; providerRef: string; amountMinor: number; currency: string }

/** What any payment company must do for FITVERSE. Add JazzCash, Easypaisa or a card gateway by implementing this. */
export interface PaymentProvider {
  id: string;
  /** Country codes it can charge in, or null for any. */
  countries: string[] | null;
  /** Called again with the same paymentId after a lost reply, and must then return the same charge. */
  createCharge(charge: Charge): Promise<{ providerRef: string; checkoutUrl: string }>;
  /** Returns null when the signature is wrong. Must be given the exact bytes received. */
  readWebhook(rawBody: string, headers: Record<string, string | string[] | undefined>): PaymentEvent | null;
}

/** Development only: no money moves. */
export class SandboxPayments implements PaymentProvider {
  id = 'sandbox'; countries = null;
  #secret: string;
  constructor(secret: string) { this.#secret = secret; }
  async createCharge(charge: Charge) { return { providerRef: `sbx_${charge.paymentId}`, checkoutUrl: `/v1/sandbox/payments/${charge.paymentId}/complete` }; }
  readWebhook(rawBody: string, headers: Record<string, string | string[] | undefined>) {
    const signature = headers['x-sandbox-signature'];
    if (typeof signature !== 'string' || !signatureMatches(rawBody, signature, this.#secret)) return null;
    return JSON.parse(rawBody) as PaymentEvent;
  }
  /** Builds the message a real provider would send. */
  message(event: Omit<PaymentEvent, 'eventId'> & { eventId?: string }) {
    const body = JSON.stringify({ eventId: randomUUID(), ...event });
    return { body, headers: { 'content-type': 'application/json', 'x-sandbox-signature': sign(body, this.#secret) } };
  }
}
