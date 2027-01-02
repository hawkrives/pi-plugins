// The maker of the plugin's names, in a module of its own that imports nothing of the plugin's.
import { plugin } from "@earendil-works/pi-roam/v1";

export const studioPlugin = plugin("tung.studio");

/** Home: something new, or what is going on. */
export const StudioHome = studioPlugin.app("home");
