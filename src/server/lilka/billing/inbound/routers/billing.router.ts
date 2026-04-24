import { Input, Mutation, Router } from 'nestjs-trpc';
import {
  CancelSubscriptionResponse,
  type CreateCheckoutSessionInput,
  CreateCheckoutSessionResponse,
  MutationCreateCheckoutSessionInput,
} from '../../domain/dtos/billing.dto';
import { CancelSubscriptionUseCase } from '../../domain/use-cases/cancel-subscription.use-case';
import { CreateCheckoutSessionUseCase } from '../../domain/use-cases/create-checkout-session.use-case';

@Router({ alias: 'billingRouter' })
export class BillingRouter {
  constructor(
    private readonly createCheckoutSessionUseCase: CreateCheckoutSessionUseCase,
    private readonly cancelSubscriptionUseCase: CancelSubscriptionUseCase,
  ) {}

  @Mutation({
    input: MutationCreateCheckoutSessionInput,
    output: CreateCheckoutSessionResponse,
  })
  async createCheckoutSession(@Input() input: CreateCheckoutSessionInput) {
    return this.createCheckoutSessionUseCase.execute(input.plan);
  }

  @Mutation({
    output: CancelSubscriptionResponse,
  })
  async cancelSubscription() {
    return this.cancelSubscriptionUseCase.execute();
  }
}
