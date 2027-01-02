// The page, drawn as Pi draws it (`page-view.tsx` of its things), and one thing more on a phone: Coding's, once shown, stays on the
// page out of sight while another app is, so that coming back to a chat builds nothing anew and finds it where it was read. Hidden,
// its effects are ended (React's `Activity`): it marks nothing as read, takes no key and has nothing in the bar, and shows what is
// new when it is back. Pi hands no built-in to what replaces its page, so its file is followed here; a test says when that changes.
import { CodingApp } from "@earendil-works/pi-roam/v1/coding";
import {
	Apps,
	ErrorLine,
	HostedView,
	NotAvailable,
	type PageView,
	Settings,
	type Target,
	useHostedRoute,
	useNarrowViewport,
	useRegistry,
} from "@earendil-works/pi-roam/v1/web";
import {
	NamedCommandScope,
	PageCurrent,
	type PageShown,
	targetKey,
	usePageStep,
} from "@earendil-works/pi-roam/v1/web/kit";
import { TargetCommands } from "@earendil-works/pi-roam/v1/web/things";
import { Activity, Component, type ComponentProps, type ComponentType, type ReactNode, useMemo, useState } from "react";

type Page<Kind extends PageShown["kind"]> = Extract<PageShown, { readonly kind: Kind }>;

export function PageKept({ page, current }: ComponentProps<typeof PageView>) {
	const narrow = useNarrowViewport();
	const app = useRegistry(Apps)?.byId.get(CodingApp)?.value;
	const shown = page.kind === "app" && page.app.id === CodingApp ? page : undefined;
	const [last, setLast] = useState(shown);
	if (shown !== undefined && shown !== last) setLast(shown);
	// Not what an apply made old.
	const coding = shown ?? (narrow && last?.app === app ? last : undefined);
	return (
		<>
			{/* First, as whoever looks for something on the page takes the first of it. */}
			{shown === undefined ? (
				<PageCurrent current={current}>
					<Drawn current={current} page={page} />
				</PageCurrent>
			) : null}
			{coding === undefined ? null : (
				<Activity mode={shown === undefined ? "hidden" : "visible"}>
					<Alone hidden={shown === undefined}>
						<PageCurrent current={current && shown !== undefined}>
							<App current={current && shown !== undefined} page={coding} />
						</PageCurrent>
					</Alone>
				</Activity>
			)}
		</>
	);
}

type AloneProps = { readonly hidden: boolean; readonly children: ReactNode };
type AloneState = { readonly hidden: boolean; readonly failed: { readonly error: unknown } | undefined };

/** What fails out of sight is gone without a word, and begun anew once it is shown; what fails in sight is Pi's to say. */
class Alone extends Component<AloneProps, AloneState> {
	override state: AloneState = { hidden: this.props.hidden, failed: undefined };

	static getDerivedStateFromProps({ hidden }: AloneProps, state: AloneState): AloneState | null {
		return hidden === state.hidden ? null : { hidden, failed: undefined };
	}

	static getDerivedStateFromError(error: unknown): Partial<AloneState> {
		return { failed: { error } };
	}

	override render() {
		if (this.state.failed === undefined) return this.props.children;
		if (!this.props.hidden) throw this.state.failed.error;
		return null;
	}
}

function Drawn({ page, current }: { readonly page: PageShown; readonly current: boolean }) {
	switch (page.kind) {
		case "unavailable":
			return <NotAvailable />;
		case "failed":
			return <ErrorLine text={page.error} />;
		case "app":
			return <App current={current} page={page} />;
		case "target":
			return <OfTarget current={current} page={page} />;
		default:
			return null;
	}
}

function App({ page, current }: { readonly page: Page<"app">; readonly current: boolean }) {
	const route = useHostedRoute(page.app.route, page.piece, usePageStep(page, current));
	const { component: View } = page.app;
	const { focus, path, root } = page;
	const name = `app ${page.app.id}`;
	return useMemo(
		() => (
			<NamedCommandScope name={name}>
				<View focus={focus} path={path} root={root} route={route} />
			</NamedCommandScope>
		),
		[name, View, focus, path, root, route],
	);
}

function OfTarget({ page, current }: { readonly page: Page<"target">; readonly current: boolean }) {
	const { target, content } = page;
	const onPiece = usePageStep(page, current);
	switch (content.kind) {
		case "view":
			return <Hosted onPiece={onPiece} piece={content.piece} shown={content.shown} target={target} />;
		case "settings":
			return target.kind === "thing" || target.kind === "workspace" ? (
				<Settings key={targetKey(target)} target={target} />
			) : null;
		case "none":
			// Says that nothing shows it.
			return <HostedView onPiece={onPiece} piece={[]} target={target} />;
	}
}

type Shown = Extract<Page<"target">["content"], { readonly kind: "view" }>["shown"];

function Hosted({
	target,
	shown,
	piece,
	onPiece,
}: {
	readonly target: Target;
	readonly shown: Shown;
	readonly piece: readonly string[];
	readonly onPiece: ReturnType<typeof usePageStep>;
}) {
	const route = useHostedRoute(shown.entry.route, piece, onPiece);
	// Each kind of view takes its target's ids by their names, which are all a target has.
	const View = shown.entry.component as unknown as ComponentType<{ readonly route: typeof route }>;
	const { kind, ...ids } = target;
	return (
		<NamedCommandScope key={targetKey(target)} name={`view ${shown.entry.id}`}>
			{kind === shown.kind ? <View {...ids} route={route} /> : null}
			<TargetCommands target={target} />
		</NamedCommandScope>
	);
}
