// What can be done with the session shown, from its own name: Pi's own menu of the session's row in the sidebar, with its
// rights, words, questions and whatever other plugins add to it. Nothing here is an action of Studio's. On a phone the sheet
// the name opens has the usual few as buttons and the rest behind More; on a desktop the name opens the menu itself.
import { Text } from "@earendil-works/elanor-react";
import { type Context, MyMarks, NAME_MAX, type ThingId, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { messages as piMessages } from "@earendil-works/pi-roam/v1/coding";
import {
	ActionRow,
	ArchiveIcon,
	ConfirmSheet,
	DeleteIcon,
	EditIcon,
	ErrorLine,
	KeyboardArrowDownIcon,
	ManageDialog,
	Menu,
	MoreHorizIcon,
	MoveDialog,
	MoveUpIcon,
	navigate,
	PersonAddIcon,
	RowList,
	RowSheet,
	SettingsIcon,
	useAction,
	useHeld,
	useLinks,
	useMessages,
	useMessageText,
	usePageView,
	usePopup,
	useWorkspace,
} from "@earendil-works/pi-roam/v1/web";
import type { RailModel, RowMenu } from "@earendil-works/pi-roam/v1/web/coding";
import {
	type ComponentType,
	Fragment,
	type ReactNode,
	useLayoutEffect,
	useMemo,
	useRef,
	useState,
	useSyncExternalStore,
} from "react";
import styles from "./acts.module.css";
import { useMood } from "./awake.ts";
import { CreatureTile } from "./creature.tsx";
import { say } from "./done.tsx";
import { messages } from "./messages.ts";

export type Item = Extract<RowMenu, { readonly kind: "ready" }>["items"][number];
export type Dialog = Extract<Item, { readonly kind: "dialog" }>["dialog"];
type Run = (context: Context) => Promise<unknown>;

const ARCHIVE = "pi.coding.archive";
/** The usual few, in this order; Share only where one of the others isn't there. */
const USUAL = [ARCHIVE, "pi.coding.rename", "pi.coding.pin", "pi.coding.unpin", "pi.coding.share"];
const FEW = 3;
/** The mark Pi's own Pin sets (`pi.coding`, pins.ts). */
const PINNED = "pi.coding.pinned";

/** The sidebar's model, whose menus these are. Pi keeps the sidebar on the page also while it is hidden. */
let rail: RailModel | undefined;
const watchers = new Set<() => void>();
const give = (next: RailModel | undefined) => {
	rail = next;
	for (const tell of watchers) tell();
};

/** The sidebar gives its model to the name, for as long as it is there. */
export function useGivenToName(model: RailModel): void {
	useLayoutEffect(() => {
		give(model);
		return () => {
			if (rail === model) give(undefined);
		};
	}, [model]);
}

export const useRail = () =>
	useSyncExternalStore(
		(tell) => {
			watchers.add(tell);
			return () => watchers.delete(tell);
		},
		() => rail,
	);

const NO_READ = [] as const;

/** The menu Pi's sidebar has for `session`, read while this is called. */
function useRowMenu(model: RailModel, session: WorkspaceId): RowMenu {
	const { menus, source } = model;
	const page = usePageView();
	const path = "path" in page ? page.path : undefined;
	const above = useMemo(() => {
		const ids = path?.map((row) => row.workspace) ?? [];
		return ids.slice(0, Math.max(0, ids.indexOf(session)));
	}, [path, session]);
	const level = source.useLevel(above.at(-1), above);
	const row =
		level.kind === "ready"
			? model.level(level.value).sessions.find((each) => each.kind === "workspace" && each.workspace === session)
			: undefined;
	const own = source.useFacts(session);
	const parent = source.useFacts(above.at(-1));
	const marks = useHeld(MyMarks, {}, NO_READ);
	const set = marks.kind === "ready" ? marks.held.plain.set : undefined;
	if (level.kind === "loading") return level;
	if (level.kind === "failed") return level;
	if (row === undefined) return { kind: "unavailable" };
	// Pin is Pi's too, but the row itself brings the call that sets the person's mark.
	const levels = {
		own,
		parent,
		sessions: level,
		pin: set === undefined ? undefined : pinBy(set),
	};
	return menus.menu(row, levels);
}

type SetMark = Extract<ReturnType<typeof useHeld<typeof MyMarks>>, { readonly kind: "ready" }>["held"]["plain"]["set"];
const pinBy = (set: SetMark) => async (session: WorkspaceId, value: boolean, context: Context) => {
	await set({ workspace: session, row: session, mark: PINNED, value }, context);
};

/**
 * The menu Pi's sidebar has for `thing`, living in `session` (the things a session's tabs show live there), with Share
 * where the person may share there: Pi's row of a thing has none, but its Settings has, and so does Pi's command menu.
 */
export function useThingMenu(model: RailModel, session: WorkspaceId, thing: ThingId): RowMenu {
	const { source } = model;
	const page = usePageView();
	const path = "path" in page ? page.path : undefined;
	const to = useMemo(() => {
		const ids = path?.map((row) => row.workspace) ?? [];
		const at = ids.indexOf(session);
		return at < 0 ? [session] : ids.slice(0, at + 1);
	}, [path, session]);
	const listed = source.useThings(session);
	const grouping = source.useGrouping();
	const own = source.useFacts(session);
	const things = useMemo(
		() => model.sessionThings(session, to, listed, grouping),
		[model, session, to, listed, grouping],
	);
	if (things.kind === "loading" || things.kind === "failed") return things;
	const row = [...things.content, ...things.here.flatMap((group) => group.rows)].find((each) => each.thing === thing);
	if (row === undefined) return { kind: "unavailable" };
	const menu = model.menus.menu(row, { own, parent: own, sessions: { kind: "loading" } });
	if (menu.kind !== "ready" || own.kind !== "ready" || !own.value.may.share) return menu;
	if (menu.items.some((item) => item.id === SHARE)) return menu;
	const share: Item = {
		id: SHARE,
		title: piMessages.message("share"),
		icon: "share",
		danger: false,
		kind: "dialog",
		dialog: { kind: "share", workspace: session, thing },
	};
	// Where Pi puts it on a place's row: before Settings.
	const at = menu.items.findIndex((item) => item.icon === "settings");
	const items = [...menu.items];
	items.splice(at < 0 ? items.length : at, 0, share);
	return { ...menu, items };
}

const SHARE = "pi.coding.share";

/** Pi's signs for its own items, which it names; a plugin's item brings its own. */
const SIGNS: Readonly<Record<string, ComponentType>> = {
	rename: EditIcon,
	share: PersonAddIcon,
	move: MoveUpIcon,
	settings: SettingsIcon,
	archive: ArchiveIcon,
	remove: DeleteIcon,
};
const signOf = ({ icon }: Item) => (typeof icon === "string" ? SIGNS[icon] : icon);

/** Does what takes the session off the page, and says how it ended there where the person is by then. */
export function useAway(session: WorkspaceId | undefined): (item: Item | Run) => void {
	const action = useAction();
	const parent = useParent(session);
	return (item) =>
		void action.run(async (context) => {
			try {
				if (typeof item === "function") await item(context);
				else if (item.kind === "run") {
					await item.run(context);
					if (session !== undefined && parent !== undefined)
						say({ done: { said: messages.message("archived"), useUndo: backTo(session, parent) } });
				}
			} catch (error) {
				say({ failed: error });
			}
		});
}

const INFO = ["info"] as const;

function useParent(session: WorkspaceId | undefined): WorkspaceId | undefined {
	const own = useWorkspace(session, INFO);
	return own.kind === "ready" ? (own.held.data.info.parent ?? undefined) : undefined;
}

/** Out of the Archive again, and open: by the person's rights at the place above. */
const backTo = (session: WorkspaceId, parent: WorkspaceId) => (): Run | undefined => {
	const above = useWorkspace(parent, NO_READ);
	const links = useLinks();
	const move = above.kind === "ready" ? above.held.can.move : undefined;
	if (move === undefined) return undefined;
	return async (context) => {
		await move.archiveWorkspace({ workspace: session, archived: false }, context);
		links.open({ kind: "workspace", workspace: session });
	};
};

/** What the sheet of the name gets, to show and to end by. */
export type NamedActs = {
	readonly menu: RowMenu | undefined;
	/** Renames the session, where the person may. */
	readonly rename: ((name: string, context: Context) => Promise<unknown>) | undefined;
	/** Runs `act` once the sheet has gone. */
	readonly then: (act: () => void) => void;
	/** The sheet has gone. */
	readonly ended: () => void;
	readonly away: (item: Item | Run) => void;
	readonly more: () => void;
	/** Opens what `dialog` asks once the sheet has gone. */
	readonly ask: (dialog: Dialog) => void;
};

type NameActsProps = {
	readonly session: WorkspaceId | undefined;
	readonly name: string;
	/** Nothing of it is open any more. */
	readonly onClose: () => void;
	/** The first sheet. */
	readonly children: (acts: NamedActs) => ReactNode;
};

/** The menu of the thing shown, as rows in the name's sheet on a phone; its name is renamed in its Settings there. */
export function ThingRows({
	session,
	thing,
	acts,
	close,
	onGone,
}: {
	readonly session: WorkspaceId;
	readonly thing: ThingId;
	readonly acts: NamedActs;
	readonly close: () => void;
	/** The thing is deleted. */
	readonly onGone: () => void;
}) {
	const model = useRail();
	return model === undefined ? null : (
		<ThingRowsOf acts={acts} close={close} model={model} onGone={onGone} session={session} thing={thing} />
	);
}

function ThingRowsOf({
	model,
	session,
	thing,
	acts,
	close,
	onGone,
}: Parameters<typeof ThingRows>[0] & { readonly model: RailModel }) {
	const menu = useThingMenu(model, session, thing);
	const shown: RowMenu =
		menu.kind === "ready" ? { ...menu, items: menu.items.filter((item) => item.id !== "pi.coding.rename") } : menu;
	return (
		<Rest
			close={close}
			menu={shown}
			whole
			onDialog={(dialog) => {
				acts.ask(
					dialog.kind === "remove"
						? {
								...dialog,
								remove: async (context) => {
									await dialog.remove(context);
									onGone();
								},
							}
						: dialog,
				);
				close();
			}}
		/>
	);
}

/** The sheets the name of `session` opens on a phone: `children`, then what More has, then what one of those asks. */
export function NameActs(props: NameActsProps) {
	const model = useRail();
	// In another app's page there is no sidebar, and so no menu of it.
	return model === undefined || props.session === undefined ? (
		<Sheets {...props} menu={undefined} />
	) : (
		<WithMenu {...props} model={model} session={props.session} />
	);
}

function WithMenu({ model, ...props }: NameActsProps & { readonly model: RailModel; readonly session: WorkspaceId }) {
	return <Sheets {...props} menu={useRowMenu(model, props.session)} />;
}

function Sheets({ session, name, onClose, children, menu }: NameActsProps & { readonly menu: RowMenu | undefined }) {
	const [step, setStep] = useState<"name" | "more" | Dialog>("name");
	const next = useRef<(() => void) | undefined>(undefined);
	const away = useAway(session);
	const mood = useMood(session);
	const then = (act: () => void) => {
		next.current = act;
	};
	/** What was chosen, or nothing more. */
	const ended = () => {
		const act = next.current;
		next.current = undefined;
		stays.current = false;
		act?.();
		if (!stays.current) onClose();
	};
	const stays = useRef(false);
	const go = (to: "more" | Dialog) => {
		stays.current = true;
		setStep(to);
	};
	const acts = {
		menu,
		rename: renameOf(menu),
		then,
		ended,
		away,
		more: () => go("more"),
		ask: (dialog: Dialog) => then(() => go(dialog)),
	};
	if (step === "name") return children(acts);
	if (step !== "more") return <Asked dialog={step} away={away} onClose={onClose} />;
	return (
		<RowSheet
			data={{ "data-studio-more-acts": "" }}
			Icon={() => (session === undefined ? null : <CreatureTile id={session} mood={mood} />)}
			line={null}
			onClose={ended}
			title={name}
		>
			{({ close }) => (
				<Rest
					close={close}
					menu={menu}
					onDialog={(dialog) => {
						then(() => go(dialog));
						close();
					}}
				/>
			)}
		</RowSheet>
	);
}

function renameOf(menu: RowMenu | undefined): NamedActs["rename"] {
	const item = menu?.kind === "ready" ? menu.items.find(({ id }) => id === "pi.coding.rename") : undefined;
	return item?.kind === "dialog" && item.dialog.kind === "rename" ? item.dialog.rename : undefined;
}

/** The usual few of `menu`, and its two runs without them. */
function parted(menu: RowMenu | undefined) {
	if (menu?.kind !== "ready") return { few: [], rest: [] };
	const all = [...menu.items, ...menu.end];
	const usual = USUAL.flatMap((id) => all.filter((item) => item.id === id));
	// A session with acts of its own (`own-acts.ts`) may have none of them: then the first of what it has.
	const few = (usual.length > 0 ? usual : all).slice(0, FEW);
	const rest = [menu.items, menu.end].map((run) => run.filter((item) => !few.includes(item)));
	return { few, rest: rest.filter((run) => run.length > 0) };
}

/** The usual few under the name, each a sign and a word, and More. */
export function ActsRow({
	acts: { menu, then, away, more },
	close,
	rename,
}: {
	readonly acts: NamedActs;
	readonly close: () => void;
	readonly rename: () => void;
}) {
	const { t } = useMessages(messages);
	const text = useMessageText();
	const action = useAction();
	const { few, rest } = parted(menu);
	const after = (act: () => void) => {
		then(act);
		close();
	};
	const press = (item: Item) => {
		if (item.id === ARCHIVE) after(() => away(item));
		// Seen where it was pressed: Pin becomes Unpin.
		else if (item.kind === "run") void action.run(item.run);
		else if (item.kind === "dialog" && item.dialog.kind === "rename") rename();
		else if (item.kind === "link") after(() => navigate(item.href));
		else if (item.kind === "dialog") after(more);
	};
	// Its room is kept while Pi is asked what the person may do.
	if (menu === undefined || (menu.kind !== "loading" && few.length + rest.length === 0)) return null;
	return (
		<>
			<div className={styles.row} data-studio-acts="">
				{few.map((item) => {
					const Sign = signOf(item);
					return (
						<button
							className={styles.act}
							data-studio-act={item.id}
							disabled={action.pending}
							key={item.id}
							onClick={() => press(item)}
							type="button"
						>
							{Sign === undefined ? null : <Sign />}
							<span>{text(item.title)}</span>
						</button>
					);
				})}
				{rest.length === 0 ? null : (
					<button
						aria-haspopup="dialog"
						className={styles.act}
						data-studio-act="more"
						onClick={() => after(more)}
						type="button"
					>
						<MoreHorizIcon />
						<span>{t("moreActs")}</span>
					</button>
				)}
			</div>
			<ErrorLine text={action.error} />
		</>
	);
}

/** The rest of the menu as rows, as Pi's sheet of a row in the sidebar has them: what deletes last and apart. */
export function Rest({
	menu,
	close,
	onDialog,
	whole = false,
}: {
	readonly menu: RowMenu | undefined;
	readonly close: () => void;
	readonly onDialog: (dialog: Dialog) => void;
	/** All of it, where no usual few stand above. */
	readonly whole?: boolean;
}) {
	const text = useMessageText();
	const action = useAction();
	const runs =
		whole && menu?.kind === "ready" ? [menu.items, menu.end].filter((run) => run.length > 0) : parted(menu).rest;
	return (
		<>
			<ErrorLine text={action.error} />
			{runs.map((run) => (
				<RowList key={run[0]?.id}>
					{run.map((item) => {
						const row = {
							danger: item.danger,
							data: { "data-studio-act": item.id },
							Icon: signOf(item),
							label: text(item.title),
							plain: !item.danger,
						};
						if (item.kind === "link") return <ActionRow key={item.id} {...row} href={item.href} />;
						const choose =
							item.kind === "dialog"
								? () => onDialog(item.dialog)
								: () =>
										void action.run(item.run).then((ended) => {
											if (ended.kind === "done") close();
										});
						return <ActionRow key={item.id} {...row} disabled={action.pending} onChoose={choose} />;
					})}
				</RowList>
			))}
		</>
	);
}

/** What an item asks before it does anything: Pi's own dialogs, as its sidebar opens them. */
export function Asked({
	dialog,
	away,
	onClose,
}: {
	readonly dialog: Dialog;
	readonly away: (run: Run) => void;
	readonly onClose: () => void;
}) {
	const { t } = useMessages(piMessages);
	const sure = useRef(false);
	switch (dialog.kind) {
		case "remove":
			return (
				<ConfirmSheet
					act={t("removeHere")}
					data={{ "data-studio-remove": "" }}
					onClose={() => {
						// Once the question is off the page's history, so that Back never leads to a session that is gone.
						if (sure.current) away(dialog.remove);
						onClose();
					}}
					onConfirm={async () => {
						sure.current = true;
					}}
					text={t(dialog.removing === "thing" ? "removeThing" : "removeWorkspace")}
					title={t("removeTitle", dialog.name)}
				/>
			);
		case "share":
			return <ManageDialog onClose={onClose} thing={dialog.thing} workspace={dialog.workspace} />;
		case "move-workspace":
			return (
				<MoveDialog
					kind={dialog.workspaceKind}
					moving="workspace"
					onClose={onClose}
					parent={dialog.parent}
					workspace={dialog.workspace}
				/>
			);
		case "move-thing":
			return (
				<MoveDialog
					from={dialog.from}
					kind={dialog.thingKind}
					moving="thing"
					name={dialog.name}
					onClose={onClose}
					thing={dialog.thing}
				/>
			);
		default:
			// Rename is done in the name's own place, and the menus here have no others.
			return null;
	}
}

/** The name in a desktop's bar: a press opens the menu a right click on the session's row in the sidebar does. */
export function NameMenu({ session, children }: { readonly session: WorkspaceId; readonly children: ReactNode }) {
	const model = useRail();
	const popup = usePopup();
	const [dialog, setDialog] = useState<Dialog>();
	// The menu's end leaves the focus to what an item opened.
	const asks = useRef(false);
	const asked = (next: Dialog | undefined) => {
		asks.current = next !== undefined;
		setDialog(next);
	};
	const away = useAway(session);
	if (model === undefined) return children;
	if (dialog?.kind === "rename")
		return (
			<NameField
				name={dialog.name}
				onEnd={(name) => {
					asked(undefined);
					if (name !== undefined) away((context) => dialog.rename(name, context));
				}}
			/>
		);
	return (
		<>
			<Menu.Root popup={popup}>
				<Menu.Trigger render={<button className={styles.name} data-studio-name-menu="" type="button" />}>
					{children}
					<KeyboardArrowDownIcon />
				</Menu.Trigger>
				<Menu.Portal>
					<Menu.Positioner align="start" sideOffset={6}>
						<Menu.Popup className={styles.menu} finalFocus={() => !asks.current}>
							<SessionItems
								away={away}
								close={() => popup.onOpenChange(false)}
								model={model}
								onDialog={asked}
								session={session}
							/>
						</Menu.Popup>
					</Menu.Positioner>
				</Menu.Portal>
			</Menu.Root>
			{dialog === undefined ? null : <Asked away={away} dialog={dialog} onClose={() => asked(undefined)} />}
		</>
	);
}

/** The name as a field, in its place: Enter or leaving it keeps what is written, Escape what was. */
export function NameField({
	name,
	onEnd,
}: {
	readonly name: string;
	readonly onEnd: (name: string | undefined) => void;
}) {
	const { t } = useMessages(piMessages);
	const field = useRef<HTMLInputElement>(null);
	const over = useRef(false);
	useLayoutEffect(() => {
		field.current?.focus();
		field.current?.select();
	}, []);
	const end = (written: string) => {
		if (over.current) return;
		over.current = true;
		const next = written.trim();
		onEnd(next === "" || next === name ? undefined : next);
	};
	return (
		<input
			aria-label={t("rename")}
			autoComplete="off"
			className={styles.field}
			data-studio-rename=""
			defaultValue={name}
			maxLength={NAME_MAX}
			onBlur={(event) => end(event.currentTarget.value)}
			onKeyDown={(event) => {
				if (event.nativeEvent.isComposing) return;
				if (event.key === "Enter") event.currentTarget.blur();
				if (event.key !== "Escape") return;
				event.stopPropagation();
				end(name);
			}}
			ref={field}
			// As wide as what is written in it, where the browser can (`field-sizing`).
			size={Math.max(12, name.length)}
		/>
	);
}

function SessionItems({
	model,
	session,
	...rest
}: Omit<ItemsProps, "menu"> & { readonly model: RailModel; readonly session: WorkspaceId }) {
	return <Items {...rest} menu={useRowMenu(model, session)} />;
}

type ItemsProps = {
	readonly menu: RowMenu;
	readonly away: (item: Item) => void;
	readonly close: () => void;
	readonly onDialog: (dialog: Dialog) => void;
};

/** A row menu's items in a menu that is open (a context menu's are the same parts): what deletes last and apart. */
export function Items({ menu, away, close, onDialog }: ItemsProps) {
	const { t } = useMessages(piMessages);
	const text = useMessageText();
	const action = useAction();
	if (menu.kind === "loading") return <Text>{t("loadingThings")}</Text>;
	if (menu.kind === "unavailable") return <Text>{t("notAllowed")}</Text>;
	if (menu.kind === "failed") return <ErrorLine text={menu.error} />;
	const press = (item: Item) => {
		if (item.id === ARCHIVE) away(item);
		else if (item.kind === "dialog") onDialog(item.dialog);
		else if (item.kind === "run")
			void action.run(item.run).then((ended) => {
				if (ended.kind === "done") close();
			});
	};
	return (
		<>
			<ErrorLine text={action.error} />
			{[menu.items, menu.end]
				.filter((run) => run.length > 0)
				.map((run, at) => (
					<Fragment key={run[0]?.id}>
						{at === 0 ? null : <Menu.Separator />}
						{run.map((item) => {
							const Sign = signOf(item);
							const look = { "data-studio-act": item.id, icon: Sign === undefined ? null : <Sign /> };
							return item.kind === "link" ? (
								<Menu.LinkItem {...look} closeOnClick href={item.href} key={item.id}>
									{text(item.title)}
								</Menu.LinkItem>
							) : (
								<Menu.Item
									{...look}
									className={item.danger ? styles.danger : undefined}
									closeOnClick={item.kind === "dialog" || item.id === ARCHIVE}
									disabled={action.pending}
									key={item.id}
									onClick={() => press(item)}
								>
									{text(item.title)}
								</Menu.Item>
							);
						})}
					</Fragment>
				))}
		</>
	);
}
