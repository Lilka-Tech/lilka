import { verifyAcpLifecycleCampaign } from "./acp-lifecycle-campaign.mjs";
import { verifyAcpPolicyCampaign } from "./acp-policy-campaign.mjs";
import { verifyAcpNativePressure } from "./acp-native-pressure.mjs";
export async function verifyLocalAcpCampaign(
	context,
	registerFixture,
	{ campaign, modelFixture, spawnOwned } = {},
) {
	if (campaign === "acp-lifecycle")
		return verifyAcpLifecycleCampaign(context, registerFixture);
	if (campaign === "acp-policy")
		return verifyAcpPolicyCampaign(context, registerFixture, { modelFixture });
	if (campaign === "acp-native-pressure")
		return verifyAcpNativePressure(context, registerFixture, { spawnOwned });
	throw Error("EXPLICIT_LOCAL_ACP_CAMPAIGN_REQUIRED");
}
