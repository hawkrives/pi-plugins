// The maker of the plugin's names.

import { plugin } from "@earendil-works/pi-roam/v1";

export const mrWatchPlugin = plugin("natsume.mr-watch");

/** The buttons MR watch offers Replies, the same ids on the server and the page. */
export const OPEN_REQUEST = mrWatchPlugin.id("open-request");
export const VIEW_REQUEST = mrWatchPlugin.id("view-request");
export const FINISH_TASK = mrWatchPlugin.id("finish-task");
