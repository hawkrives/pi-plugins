// User-visible strings for Autocompact, in English.

import { autocompactPlugin } from "./plugin.ts";

export const messages = autocompactPlugin.messages({
	en: {
		title: "Autocompact",
		tickRead: "Read autocompact defaults",
		tickConfigure: "Configure autocompact defaults",
		commandTitle: "Autocompact…",
		slashHint: "Configure auto-compaction window or threshold (e.g. 200k, 1m, auto, off)",
		commandsTitle: "Commands",
		loading: "Loading compaction settings…",
		subtitle:
			"Auto-compact summarizes earlier context as it nears this size, or the model's context window if smaller.",
		statusHeading: "Current conversation",
		modelLabel: "Model",
		noModel: "No model selected",
		effectiveLabel: "Effective threshold",
		disabledStatus: "Auto-compaction is off",
		thresholds: (blocking: string, background: string | null) =>
			background === null ? `Compacts at ${blocking}` : `Background at ${background}, blocking at ${blocking}`,
		unknownWindow: "Model context window is unknown",
		scopeLabel: "Scope",
		scopeModel: "This model in this conversation",
		scopeConversation: "All models in this conversation",
		scopeWorkspace: "Workspace defaults",
		scopeGlobal: "Global defaults (all workspaces)",
		scopeNote: "Per-conversation settings override workspace and global defaults.",
		windowLabel: "Preset window",
		presetAuto: "Auto (model full window)",
		preset200k: "200K",
		preset400k: "400K",
		preset1m: "1M",
		customLabel: "Custom window (tokens, e.g. 250k or 250000, min 100k)",
		customPlaceholder: "200k",
		advancedHeading: "Tuning",
		keepRecentLabel: "Keep recent tokens",
		backgroundLabel: "Background lead tokens (0 disables)",
		save: "Save",
		reset: "Reset to defaults",
		cancel: "Cancel",
		saved: "Autocompact settings updated.",
		defaultsPageTitle: "Autocompact defaults",
		defaultsEmpty:
			"Using Pi's built-in compaction defaults (full model window, 20K recent kept, 32.8K background lead).",
		enabledLabel: "Auto-compaction enabled",
		idleHeading: "Idle conversations",
		idleLabel: "Compact before the prompt cache expires",
		idleNote:
			"When nobody continues a large conversation, it is compacted about a minute before the provider forgets it, " +
			'if that is expected to save at least $0.50 at the model\'s prices. With "Keep cache warm" on, that is about half ' +
			"an hour after the last answer; without it, often within 5 minutes.",
		windowFieldLabel: "Default window (tokens or auto)",
	},
});
