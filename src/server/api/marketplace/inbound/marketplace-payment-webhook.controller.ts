import {
	BadRequestException,
	Controller,
	Headers,
	HttpCode,
	Inject,
	Post,
	Req,
} from "@nestjs/common";
import type { FastifyRequest } from "fastify";
import { MarketplacePaymentProviderService } from "../domain/services/marketplace-payment-provider.service";

type RawBodyRequest = FastifyRequest & { rawBody?: Buffer };

@Controller("webhook")
export class MarketplacePaymentWebhookController {
	constructor(
		@Inject(MarketplacePaymentProviderService)
		private readonly payments: MarketplacePaymentProviderService,
	) {}

	@Post("stripe-marketplace")
	@HttpCode(200)
	receive(
		@Req() request: RawBodyRequest,
		@Headers("stripe-signature") signature?: string,
	) {
		if (!request.rawBody || !signature)
			throw new BadRequestException(
				"Raw body and Stripe-Signature are required",
			);
		return this.payments.receiveWebhook(
			request.rawBody.toString("utf8"),
			signature,
		);
	}
}
