import { pullsPlugin } from "./plugin.ts";
export const messages = pullsPlugin.messages({ en: { failed: (words: string) => words } });
