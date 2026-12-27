// The texts people read.

import { quotaPlugin } from "./plugin.ts";

export const messages = quotaPlugin.messages({
	en: {
		title: "Quota",
		tickRead: "See quota",
		tickManage: "Sign in and refresh",
		claude: "Claude",
		copilot: "GitHub Copilot",
		used: (percent: number) => `${percent}% used`,
		unlimited: "Unlimited",
		resets: (when: string) => `Resets ${when}`,
		checked: (when: string) => `Checked ${when}`,
		refresh: "Refresh",
		signOut: "Sign out",
		noLimits: "No limits reported.",
		signInAgain: "The sign-in no longer works. Sign out, then sign in again.",
		unreachable: "Couldn't reach the service. These may be old numbers.",
		unexpected: "The service answered in a way this plugin doesn't understand. These may be old numbers.",
	},
});
