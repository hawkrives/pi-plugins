// Pi's own places by their addresses. Pi exports none of these, so they are written here once: the pieces of Coding's
// address (`plugins/coding`), the page of a workspace's settings, and Pi's Home, which ours stands in for. A test goes to
// each (`test/browser.test.ts`).
import type { WorkspaceId } from "@earendil-works/pi-roam/v1";
import { CodingApp } from "@earendil-works/pi-roam/v1/coding";
import { homePath } from "@earendil-works/pi-roam/v1/web";

/** Pieces of Coding's address: its Inbox, its Settings, and where a session begins. */
export const INBOX = "~inbox";
export const SETTINGS = "~settings";
export const NEW = "~new";

export const PI_HOME = "pi.home.app";
export const PLUGINS = "pi.chrome.plugins";

export const inboxPath = () => homePath([INBOX], CodingApp);
export const startPath = (place: WorkspaceId) => homePath([NEW, place], CodingApp);
export const settingsPath = (pi: string) => `/w/${pi}/settings`;

/** Whether `pathname` is a workspace's, by its ids alone (`/at/w/…`) or whole. */
export const isWorkspacePath = (pathname: string) => /^\/(at\/)?w\//.test(pathname);

/** Whether `address` is the Settings of a place or a thing, drawn in Coding. */
export const isSettingsPath = (address: string) => /\/~settings(?=[/?]|$)/.test(address);
