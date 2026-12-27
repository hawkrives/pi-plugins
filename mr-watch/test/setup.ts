// Clones whose remotes read as a forge's, and a session with no task.

import { mkdirSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import {
	type Ctx,
	type FolderPath,
	type PersonId,
	type PiRoamPrincipal,
	type SessionId,
	sessionOf,
	until,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import { type MachineId, ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import { makeWorkspace, OneThing, Things } from "@earendil-works/pi-roam/v1/server";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { within } from "@earendil-works/pi-roam/v1/testing";
import { clone, sh } from "../../tasks/test/clones.ts";

/** A clone whose remote reads as `project` on `host`, reached through an `ssh` that stays on this device. */
export function forgeClone(dir: string, host: string, project: string): string {
	const name = project.split("/")[1]!;
	const work = clone(dir, name);
	const served = join(dir, "ssh-root");
	mkdirSync(join(served, project, ".."), { recursive: true });
	symlinkSync(join(dir, "remotes", `${name}.git`), join(served, `${project}.git`));
	const ssh = join(dir, "ssh");
	// Its last argument is the command for the other side, such as git-upload-pack 'o/api.git'.
	writeFileSync(ssh, `#!/bin/sh\ncd '${served}' || exit 1\nfor last; do :; done\neval "$last"\n`, { mode: 0o755 });
	sh(work, "git", "config", "core.sshCommand", ssh);
	sh(work, "git", "remote", "set-url", "origin", `git@${host}:${project}.git`);
	return work;
}

/** Commits `file` in the task's checkout, pushes it on `bookmark`, and answers the commit. */
export function push(folder: string, bookmark: string, file: string): string {
	writeFileSync(join(folder, file), `${file}\n`);
	sh(folder, "jj", "commit", "-m", `add ${file}`);
	sh(folder, "jj", "bookmark", "set", bookmark, "-r", "@-");
	sh(folder, "jj", "git", "push", "--bookmark", bookmark);
	return sh(folder, "jj", "log", "--no-graph", "-r", "@-", "-T", "commit_id").trim();
}

/** A session named Reviewer, with no task, in a project of its own in `dir`. */
export async function plainSession(
	ctx: Ctx<PiRoamPrincipal>,
	pi: WorkspaceId,
	person: PersonId,
	dir: string,
): Promise<SessionId> {
	const device = (await ctx.get(OneThing, { kind: ThisDevice.name })).thing;
	const machine = (await until(device, (id) => id !== "", within("this device", ctx))) as MachineId;
	const location = { machine, folder: dir as FolderPath };
	const by = { kind: "person", person } as const;
	const project = await makeWorkspace(
		await ctx.get(Things, {}),
		Project,
		{ workspace: pi, name: "Else", input: location, by },
		ctx,
	);
	const session = await makeWorkspace(
		await ctx.get(Things, {}),
		SessionWorkspace,
		{ workspace: project.workspace, name: "Reviewer", input: { location: { kind: "folder", location } }, by },
		ctx,
	);
	return sessionOf(session.workspace);
}
