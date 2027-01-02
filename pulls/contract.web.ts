// The names by which other plugins' pages open the reader.

import { plugin } from "@earendil-works/pi-roam/v1/web";
import type { ReactNode } from "react";
import { pullsPlugin } from "./plugin.ts";
import type { Shown } from "./target.ts";

const web = plugin(pullsPlugin.name);

/** A tab for each: the link without `https://`; none: a field to open one. */
export const PullsPane = web.sidePart<Shown>("pane");

export type RequestLinkProps = { readonly url: string; readonly children: ReactNode };
/** A link to a pull request, merge request, or issue that opens it beside the session it stands in. */
export const RequestLink = web.component<RequestLinkProps>("link");
