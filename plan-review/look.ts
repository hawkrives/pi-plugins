// How a plan's source and what changed in it look.

import type { CSSProperties } from "react";
import { READING } from "../shared/page.tsx";

/** Lines of source: wrapped, since a plan's lines are long. */
export const CODE: CSSProperties = { ...READING, font: "var(--semantic-typography-code-secondary)", margin: 0 };
export const ADDED: CSSProperties = { background: "var(--semantic-color-background-fill-secondary-positive)" };
export const REMOVED: CSSProperties = { background: "var(--semantic-color-background-fill-secondary-negative)" };
