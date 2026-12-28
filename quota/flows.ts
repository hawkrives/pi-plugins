// The providers plugin's sign-in flows (named as its model provider kinds), used here for a sign-in of our own.

import type { FlowName } from "@earendil-works/pi-roam/v1/auth";
import type { Service } from "./contract.ts";

export const FLOWS: Readonly<Record<Service | "openrouter", FlowName>> = {
	claude: "pi.providers.anthropic" as FlowName,
	copilot: "pi.providers.github-copilot" as FlowName,
	openrouter: "pi.providers.openrouter" as FlowName,
};
