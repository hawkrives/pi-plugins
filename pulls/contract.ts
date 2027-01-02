// What the pane asks the server of a pull request, merge request, or issue. Nothing is kept: each call asks the forge.

import { arr, bool, int, method, obj, oneOf, opt, Server, type Static, str } from "@earendil-works/pi-roam/v1";
import { messages } from "./messages.ts";
import { pullsPlugin } from "./plugin.ts";

export { messages };

export const ForgeName = oneOf("github", "gitlab");

const Note = obj({ author: str(), at: int(), body: str(), url: str() });
export type Note = Static<typeof Note>;

/** Something said: a comment, a review, or a thread with its replies. */
export const Entry = obj({
	id: str(),
	kind: oneOf("comment", "approved", "changes", "review", "thread"),
	...{ author: str(), at: int(), body: str(), url: str() },
	replies: arr(Note),
	/** The file a thread is on, and the line; `0`: the whole file, or a line that is gone. */
	path: opt(str()),
	line: opt(int()),
	resolved: opt(bool()),
	outdated: opt(bool()),
});
export type Entry = Static<typeof Entry>;

/** `warned`: it failed, and is allowed to. `manual`: it waits for someone to start it. */
export const CheckState = oneOf("failed", "warned", "running", "waiting", "manual", "canceled", "passed", "skipped");
export type CheckState = Static<typeof CheckState>;

export const Check = obj({
	name: str(),
	/** The workflow or stage it is part of; `""`: none. */
	group: str(),
	state: CheckState,
	url: str(),
	/** It is a job whose log can be read by its `url`. */
	log: bool(),
});
export type Check = Static<typeof Check>;

export const Item = obj({
	kind: oneOf("pull", "issue"),
	forge: ForgeName,
	url: str(),
	/** `owner/repo#12` or `group/project!12`. */
	label: str(),
	/** Its project's page, which relative links in its text start from. */
	home: str(),
	title: str(),
	state: oneOf("open", "draft", "merged", "closed"),
	author: str(),
	at: int(),
	body: str(),
	labels: arr(str()),
	/** Oldest first. */
	entries: arr(Entry),
	/** Older ones were left out. */
	older: bool(),
	pull: opt(
		obj({
			from: str(),
			into: str(),
			added: int(),
			removed: int(),
			files: int(),
			conflict: bool(),
			review: oneOf("", "approved", "changes", "required"),
			/** What needs a person first. */
			checks: arr(Check),
			moreChecks: bool(),
		}),
	),
});
export type Item = Static<typeof Item>;

export const ChangedFile = obj({
	path: str(),
	/** Its name before; the same unless it was renamed. */
	from: str(),
	status: oneOf("added", "removed", "renamed", "changed"),
	added: int(),
	removed: int(),
	/** Its hunks; left out when there are none to show: a binary or a very large file. */
	patch: opt(str()),
});
export type ChangedFile = Static<typeof ChangedFile>;

export const Files = obj({ files: arr(ChangedFile), more: bool() });
export type Files = Static<typeof Files>;

/** A repository that the session works in. */
export const Repository = obj({ name: str(), forge: ForgeName, host: str(), project: str() });
export type Repository = Static<typeof Repository>;

const Url = str({ min: 1, max: 2000 });

/** For the Pi's owners: it reads with the logins of `gh` and `glab` on this device. */
export const PullReader = pullsPlugin.remote("reader", {
	version: 1,
	params: {},
	hostAddress: () => Server(),
	admission: obj({}),
	state: {},
	methods: {
		/**
		 * The repositories at a location: the folder's own, or those of the folders in it. None on another machine than
		 * this device.
		 */
		repositories: method(obj({ machine: str(), folder: str({ min: 1, max: 4096 }) }), arr(Repository)),
		read: method(obj({ url: Url }), Item),
		files: method(obj({ url: Url }), Files),
		/** The end of the log of the job at `url`, as a check names it. */
		log: method(obj({ url: Url }), obj({ text: str(), cut: bool() })),
	},
});
