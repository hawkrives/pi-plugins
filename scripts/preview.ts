// A throwaway Pi for this checkout, so that people can try its plugins without the Pi they use, and several checkouts
// at once. It has its own data, home folder and port, and the upgrade check's seeds fill it. README.md, "Previews".
//
//   npm run preview                   # start it, or put the checkout's edits on it; prints a new sign-in link
//   npm run preview:stop [-- <port>]  # stop it and delete its data
//   npm run preview:list

import { execFileSync, spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { abandoned, claim, type Slot, slots } from "./preview/slots.ts";

const REPOSITORY = fileURLToPath(new URL("..", import.meta.url)).replace(/\/$/, "");
const ROOT = join(process.env.XDG_STATE_HOME ?? join(homedir(), ".local/state"), "pi-previews");
const PI = join(REPOSITORY, "node_modules/.bin/pi-roam");
const START_MS = 60_000;

const read = (program: string, args: string[], env = process.env) =>
	execFileSync(program, args, { encoding: "utf8", env, stdio: ["ignore", "pipe", "inherit"] }).trim();
const works = (program: string, args: string[]) => spawnSync(program, args, { stdio: "ignore" }).status === 0;

const unit = ({ port }: Slot) => `pi-preview-${port}.service`;
const runs = (slot: Slot) => works("systemctl", ["--user", "is-active", "--quiet", unit(slot)]);
const data = ({ dir }: Slot) => join(dir, "data");
/** Its own home: a preview's agents and tasks work in the home folder, and would find the real repositories there. */
const environment = ({ dir }: Slot) => ({ HOME: join(dir, "home"), TMPDIR: join(dir, "tmp") });

/**
 * The arguments to run `command` as a unit of its own: as a child of the Pi whose agent asks, it would count against
 * that Pi's memory limit, and stop with it.
 */
function asUnit(slot: Slot, options: readonly string[], command: readonly string[]): string[] {
	const variables = { ...environment(slot), PATH: process.env.PATH };
	return [
		...["--user", "--quiet", "--collect", "--property=MemoryMax=1500M", "--property=CPUWeight=50"],
		...Object.entries(variables).map(([name, value]) => `--setenv=${name}=${value}`),
		...options,
		...command,
	];
}

/** This machine's name on the tailnet; undefined without Tailscale. */
function tailnetName(): string | undefined {
	const ran = spawnSync("tailscale", ["status", "--json", "--peers=false"], { encoding: "utf8" });
	if (ran.status !== 0) return undefined;
	return JSON.parse(ran.stdout).Self?.DNSName?.replace(/\.$/, "") || undefined;
}

/** Copies what a Pi loads: installed from the checkout itself, it would also find the plugins in `node_modules`. */
function copyPlugins({ dir }: Slot): string[] {
	const { plugins } = JSON.parse(readFileSync(join(REPOSITORY, "package.json"), "utf8")).chord;
	const to = join(dir, "package");
	rmSync(to, { recursive: true, force: true });
	for (const name of [...plugins, "shared", "package.json"]) {
		cpSync(join(REPOSITORY, name), join(to, name), { recursive: true });
	}
	return plugins;
}

/** Writes sample data. A seed that fails leaves its plugin empty, which is no reason not to show the rest. */
function seed(slot: Slot, plugins: readonly string[]): void {
	const files = plugins.map((name) => join(REPOSITORY, name, "test/seed.ts")).filter((file) => existsSync(file));
	const command = [
		process.execPath,
		"--disable-warning=ExperimentalWarning",
		...["--import", "@earendil-works/pi-roam/v1/testing/register"],
		join(REPOSITORY, "scripts/upgrade/phase.ts"),
		slot.dir,
		...files.map((file) => `write:${file}`),
	];
	const options = ["--wait", "--pipe", `--working-directory=${REPOSITORY}`, "--property=RuntimeMaxSec=5min"];
	const ran = spawnSync("systemd-run", asUnit(slot, options, command), { stdio: "inherit" });
	if (ran.status !== 0) console.error("Some sample data is missing: see above. Starting anyway.");
}

async function start(slot: Slot, host: string | undefined): Promise<void> {
	const command = [PI, "server", "--dir", data(slot), "--port", String(slot.port)];
	if (host !== undefined) command.push("--public-host", `${host}:${slot.port}`);
	const options = [
		`--unit=${unit(slot)}`,
		// A forgotten one stops by itself. Its data stays for the next `npm run preview`.
		"--property=RuntimeMaxSec=12h",
		// It prints an owner link, which gives a shell as this user: not for the journal. Errors still go there.
		"--property=StandardOutput=null",
	];
	read("systemd-run", asUnit(slot, options, command));
	const until = Date.now() + START_MS;
	while (
		!(await fetch(`http://127.0.0.1:${slot.port}/`).then(
			() => true,
			() => false,
		))
	) {
		if (!runs(slot)) throw new Error(`The preview stopped as it started: journalctl --user -u ${unit(slot)}`);
		if (Date.now() > until) throw new Error(`The preview didn't answer on port ${slot.port}.`);
		await sleep(250);
	}
}

function stop(slot: Slot): void {
	if (runs(slot)) read("systemctl", ["--user", "stop", unit(slot)]);
	// Fails when the port was never served.
	works("tailscale", ["serve", `--https=${slot.port}`, "off"]);
	rmSync(slot.dir, { recursive: true, force: true });
	console.log(`Stopped the preview on ${slot.port} and deleted its data.`);
}

const list = () =>
	slots(ROOT)
		.map((slot) => `  ${slot.port}  ${runs(slot) ? "running" : "stopped"}  ${slot.repository || "(starting)"}`)
		.join("\n");

async function preview(): Promise<void> {
	const slot = claim(ROOT, REPOSITORY);
	if (slot === undefined) {
		throw new Error(
			`Every preview is taken:\n${list()}\n` +
				"Ask the person which one they are done with, then: npm run preview:stop -- <port>",
		);
	}
	const plugins = copyPlugins(slot);
	for (const name of ["home", "scratch", "tmp"]) mkdirSync(join(slot.dir, name), { recursive: true });
	if (!existsSync(data(slot))) seed(slot, plugins);
	const host = tailnetName();
	if (!runs(slot)) await start(slot, host);

	const pi = (...args: string[]) => read(PI, [...args, "--dir", data(slot)], { ...process.env, ...environment(slot) });
	const source = join(slot.dir, "package");
	const installed = pi("plugin", "sources", "--json").includes(source);
	console.log(installed ? pi("apply") : pi("plugin", "install", source, "--yes"));

	const local = `http://127.0.0.1:${slot.port}`;
	let address = local;
	if (host !== undefined) {
		if (works("tailscale", ["serve", "--bg", `--https=${slot.port}`, local]))
			address = `https://${host}:${slot.port}`;
		else console.error("Tailscale would not serve it (is this user its operator?): it opens on this machine only.");
	}
	const link = /http:\/\/127\.0\.0\.1:\d+(\/\S+)/.exec(pi("login", "--link"))?.[1];
	if (link === undefined) throw new Error("The preview gave no sign-in link.");
	console.log(`\nPreview of ${REPOSITORY}\n  Address  ${address}\n  Sign in  ${address}${link}`);
	console.log("The link works once, for 10 minutes; npm run preview makes a new one. A browser stays signed in.");
}

const [command = "start", port] = process.argv.slice(2);
try {
	for (const slot of abandoned(ROOT)) stop(slot);
	if (command === "start") await preview();
	else if (command === "list") console.log(list() || "No previews.");
	else if (command === "stop") {
		const slot = slots(ROOT).find((each) =>
			port === undefined ? each.repository === REPOSITORY : each.port === Number(port),
		);
		if (slot === undefined) console.log(port === undefined ? "This checkout has no preview." : `None on ${port}.`);
		else stop(slot);
	} else throw new Error(`Unknown command: ${command}`);
} catch (error) {
	console.error(error instanceof Error ? error.message : error);
	process.exitCode = 1;
}
