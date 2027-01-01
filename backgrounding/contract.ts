// The agents' tools for commands in the background: one switch each.

import { agentTool } from "@earendil-works/pi-roam/v1";
import { toolSwitches } from "@earendil-works/pi-roam/v1/harness";
import { backgroundingPlugin } from "./plugin.ts";

export { messages } from "./messages.ts";

export const SWITCHES = ["list", "wait", "stop", "check_ins"] as const;

export const BackgroundingToolsKind = backgroundingPlugin.thing("tools", toolSwitches(SWITCHES, "Backgrounding"));

export const LIST_TOOL = agentTool(BackgroundingToolsKind.name, "list");
export const WAIT_TOOL = agentTool(BackgroundingToolsKind.name, "wait");
export const STOP_TOOL = agentTool(BackgroundingToolsKind.name, "stop");
export const CHECK_INS_TOOL = agentTool(BackgroundingToolsKind.name, "check_ins");
