import assert from "node:assert/strict";
import { type Ctx, PI_WORKSPACE, type PiRoamPrincipal, withTicks } from "@earendil-works/pi-roam/v1";
import type { Seed, World } from "../../scripts/upgrade/world.ts";
import { BackgroundingToolsKind } from "../contract.ts";

const tools = async (w: World, ctx: Ctx<PiRoamPrincipal>) =>
	ctx.get(BackgroundingToolsKind.contract, {
		workspace: PI_WORKSPACE,
		thing: await w.thing(BackgroundingToolsKind.name),
	});

export default {
	/** One tool is switched off. */
	async write(w: World) {
		await w.as(async (ctx) => {
			const edit = withTicks(await tools(w, ctx), "edit")!;
			await edit.switchTool({ tool: "stop", on: false }, ctx);
		});
	},
	/** It still is, and can be switched on again. */
	async check(w: World) {
		await w.as(async (ctx) => {
			const edit = withTicks(await tools(w, ctx), "edit")!;
			assert.deepEqual(edit.disabled.value, ["stop"]);
			await edit.switchTool({ tool: "stop", on: true }, ctx);
		});
	},
} satisfies Seed;
