// What a key or Cmd+K can ask of the studio.
import { BoltIcon, type Command, HomeIcon } from "@earendil-works/pi-roam/v1/web";
import { messages } from "./messages.ts";
import { studioPlugin } from "./plugin.ts";

/** Home; at Home, back to where the person was. */
export const GoHome: Command = {
	id: studioPlugin.id("go-home"),
	title: messages.message("goHome"),
	icon: HomeIcon,
	keys: ["mod+j"],
};

/** The session that has waited longest for the person. */
export const NextWaiting: Command = {
	id: studioPlugin.id("next-waiting"),
	title: messages.message("nextWaiting"),
	icon: BoltIcon,
	keys: ["mod+shift+j"],
};
