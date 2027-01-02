// Keeps and undoes the agent's changes in the repository it works in, with jj or with git. A change is recorded before
// the script runs, so what the script leaves behind is never kept.

/** Runs a program, in `cwd` or else where the agent works. A program that isn't there has a code other than 0. */
export type Program = (
	command: readonly string[],
	cwd?: string,
) => Promise<{ readonly code: number; readonly out: string; readonly err: string }>;

export type Repository = {
	readonly kind: "jj" | "git";
	readonly root: string;
	/** Rejects while there are changes that undoing would lose. */
	checkClean(): Promise<void>;
	/** Makes room for the experiment's commits. Answers the branch they go to, if it has a name. */
	begin(goal: string): Promise<string | undefined>;
	/** Records the change as it is now and answers its commit; none if nothing changed since the last kept one. */
	record(message: string): Promise<string | undefined>;
	/** Commits what `attempt` recorded, and nothing else. Answers the commit. */
	keep(attempt: string, message: string): Promise<string>;
	/** Goes back to the last kept change. */
	undo(): Promise<void>;
	/** The command that brings a recorded change back. */
	bringBack(attempt: string): string;
};

const ID_LENGTH = 12;

export async function repositoryAt(program: Program): Promise<Repository> {
	// In a repository of both, git may see another state than jj does.
	const jjRoot = await program(["jj", "root"]);
	if (jjRoot.code === 0) return jj(program, jjRoot.out.trim());
	const gitRoot = await program(["git", "rev-parse", "--show-toplevel"]);
	if (gitRoot.code === 0) return git(program, gitRoot.out.trim());
	throw new Error("This folder is in no jj or git repository, so changes can't be undone here");
}

const notClean = (files: string) =>
	new Error(`There are changes that aren't committed. Commit them first, or ask whose they are:\n${files.trim()}`);

function caller(program: Program, root: string, name: string, options: readonly string[]) {
	return async (...args: string[]) => {
		const { code, out, err } = await program([name, ...options, ...args], root);
		if (code !== 0) throw new Error(`${name} ${args[0]} failed: ${`${out}\n${err}`.trim()}`);
		return { out: out.trim(), err: err.trim() };
	};
}

function jj(program: Program, root: string): Repository {
	const call = caller(program, root, "jj", ["--no-pager", "--color=never", "--quiet"]);
	const show = async (revision: string, template: string) =>
		(await call("log", "--no-graph", "-r", revision, "-T", template)).out;
	return {
		kind: "jj",
		root,
		checkClean: async () => {
			const { out } = await call("diff", "--summary");
			if (out !== "") throw notClean(out);
		},
		begin: async () => {
			// A described change may be planned work: its description isn't ours to replace.
			if ((await show("@", "description")) !== "") await call("new");
			return undefined;
		},
		record: async () => {
			const { out, err } = await call("log", "--no-graph", "-r", "@", "-T", 'commit_id ++ " " ++ empty');
			if (err.includes("Refused to snapshot"))
				throw new Error(`jj leaves files out. Ignore or remove them.\n${err}`);
			const [commit, empty] = out.split(" ");
			return empty === "true" ? undefined : commit!.slice(0, ID_LENGTH);
		},
		keep: async (attempt, message) => {
			await call("restore", "--from", attempt);
			await call("commit", "-m", message);
			return (await show("@-", "commit_id")).slice(0, ID_LENGTH);
		},
		undo: async () => {
			await call("restore");
		},
		bringBack: (attempt) => `jj restore --from ${attempt}`,
	};
}

const BRANCHES = "autoresearch/";

function git(program: Program, root: string): Repository {
	const call = caller(program, root, "git", []);
	/** Makes the files those of `commit`; new ones that aren't in it go, ignored ones stay. */
	const showFiles = async (commit: string) => {
		await call("add", "-A");
		await call("read-tree", "--reset", "-u", commit);
	};
	return {
		kind: "git",
		root,
		checkClean: async () => {
			const { out } = await call("status", "--porcelain");
			if (out !== "") throw notClean(out);
		},
		begin: async (goal) => {
			const now = (await call("branch", "--show-current")).out;
			if (now.startsWith(BRANCHES)) return now;
			const words = goal.toLowerCase().match(/[a-z0-9]+/g) ?? ["experiment"];
			const name = `${BRANCHES}${words.join("-").slice(0, 40).replace(/-$/, "")}`;
			for (let n = 1; ; n++) {
				const branch = n === 1 ? name : `${name}-${n}`;
				const taken = await program(["git", "show-ref", "--verify", "--quiet", `refs/heads/${branch}`], root);
				if (taken.code === 0) continue;
				await call("switch", "-q", "-c", branch);
				return branch;
			}
		},
		record: async (message) => {
			await call("add", "-A");
			const tree = (await call("write-tree")).out;
			if (tree === (await call("rev-parse", "HEAD^{tree}")).out) return undefined;
			const commit = (await call("commit-tree", tree, "-p", "HEAD", "-m", message)).out;
			// Without a name, git would remove it in time.
			await call("update-ref", `refs/autoresearch/${commit}`, commit);
			return commit.slice(0, ID_LENGTH);
		},
		keep: async (attempt, message) => {
			await showFiles(attempt);
			await call("commit", "-q", "-m", message);
			return (await call("rev-parse", "HEAD")).out.slice(0, ID_LENGTH);
		},
		undo: () => showFiles("HEAD"),
		bringBack: (attempt) => `git restore --source ${attempt} --worktree -- :/`,
	};
}
