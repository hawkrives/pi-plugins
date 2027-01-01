// Finishing a task from its session's menu in the sidebar: a sheet over the session that says how it goes. A page hold
// draws it, so it outlives the session's own page, which goes as the session is archived.

import { Button, Stack } from "@earendil-works/elanor-react";
import { type IdOf, PI_WORKSPACE, type SessionId } from "@earendil-works/pi-roam/v1";
import { CodingApp } from "@earendil-works/pi-roam/v1/coding";
import {
	ErrorLine,
	plugin,
	SheetFrame,
	slotOf,
	type ThingViewProps,
	useAction,
	useHeld,
	useHost,
	useMessages,
	usePageSlot,
	useSheet,
	useThing,
} from "@earendil-works/pi-roam/v1/web";
import type { RailAction } from "@earendil-works/pi-roam/v1/web/coding";
import { useEffect, useEffectEvent, useRef, useState } from "react";
import { LoadingStatus } from "../shared/page.tsx";
import { type FinishReport, leftBy, loses, TasksHome, TasksKind } from "./contract.ts";
import { TasksIcon } from "./icon.tsx";
import { Left } from "./left.tsx";
import { messages } from "./messages.ts";
import { tasksPlugin } from "./plugin.ts";

const READ = ["tasks"] as const;
const HOME_READ = ["thing"] as const;

/** The task a person asked to finish; a new object each time. */
type Asked = { readonly session: SessionId; readonly name: string };
const slots = plugin(tasksPlugin.name);
const AskedSlot = slots.pageSlot<Asked | undefined>("finishing", { initial: undefined });
/** The sessions that have a task, for the menu, which can't hold anything itself. None for anyone but an owner. */
const SessionsSlot = slots.pageSlot<readonly string[]>("sessions", { initial: [] });

/** The page's host, once the hold below is drawn: a menu's item is no component, so it can't ask for it. */
let page: ReturnType<typeof useHost> | undefined;

/** The menu's item, on the sessions that have a task. */
export const finishAction: RailAction = {
	id: tasksPlugin.id("finish"),
	title: messages.message("finishMenu"),
	icon: TasksIcon,
	// After Settings, next to Archive.
	order: 95,
	appliesTo: (row) =>
		row.kind === "workspace" && page !== undefined && slotOf(page, SessionsSlot).read().includes(row.workspace),
	run: async (row, _ctx, links) => {
		links.open({ kind: "workspace", workspace: row.workspace }, { kind: "app", app: CodingApp });
		if (page !== undefined)
			slotOf(page, AskedSlot).set({ session: row.workspace as string as SessionId, name: row.name });
	},
};

/** For the page's life: which sessions have a task, and the sheet of the one being finished. */
export function FinishHold() {
	const host = useHost();
	useEffect(() => {
		page = host;
	}, [host]);
	const home = useHeld(TasksHome, {}, HOME_READ);
	const id = home.kind === "ready" ? home.held.data.thing : "";
	const tasks = useThing(TasksKind, PI_WORKSPACE, id === "" ? undefined : (id as IdOf<typeof TasksKind>), READ);
	const [asked, setAsked] = usePageSlot(AskedSlot);
	const [, setSessions] = usePageSlot(SessionsSlot);
	const now = tasks.kind === "ready" ? tasks.held.data.tasks : undefined;
	useEffect(() => setSessions((now ?? []).map((task) => task.session)), [now, setSessions]);
	if (tasks.kind !== "ready" || asked === undefined) return null;
	return <Finish asked={asked} held={tasks.held} key={asked.session} onEnd={() => setAsked(undefined)} />;
}

function Finish({
	asked: { session, name },
	held,
	onEnd,
}: {
	readonly asked: Asked;
	readonly held: ThingViewProps<typeof TasksKind, typeof READ>["held"];
	readonly onEnd: () => void;
}) {
	const { t } = useMessages(messages);
	const manage = held.can.manage;
	const sheet = useSheet();
	const checking = useAction(held);
	const finishing = useAction(held);
	const [report, setReport] = useState<FinishReport>();
	const [done, setDone] = useState(false);
	/** Whether the folder is going now: closing the sheet then only hides it until there is an answer. */
	const going = useRef(false);
	const open = () => sheet.open("finish", { ended: () => (going.current ? undefined : onEnd()) });
	const workers = held.data.tasks.flatMap((task) => (task.coordinator === session ? [task.name] : []));
	const check = async () => {
		const result = await checking.run((ctx) => manage!.report({ session }, ctx));
		return result.kind === "done" ? result.value : undefined;
	};
	const finish = async (accepted: string[]) => {
		going.current = true;
		const result = await finishing.run((ctx) => manage!.finish({ session, accepted }, ctx));
		going.current = false;
		if (result.kind === "done") setDone(true);
		// Something may have changed since the report: show what is there now.
		else setReport(await check());
		open();
	};
	const begin = useEffectEvent(async () => {
		open();
		if (manage === undefined || workers.length > 0) return;
		const found = await check();
		if (found === undefined) return;
		if (loses(found)) setReport(found);
		else await finish(leftBy(found));
	});
	useEffect(() => {
		void begin();
	}, []);
	if (!sheet.isOpen("finish")) return null;
	const waiting = finishing.pending ? (report === undefined ? "finishing" : "finishingAnyway") : "checking";
	return (
		<SheetFrame onClose={sheet.close} title={t("finishNamed", name)}>
			<Stack align="stretch" data-tasks-finish-sheet gap="medium">
				{report !== undefined && !done && !finishing.pending ? <strong>{t("refused")}</strong> : null}
				{workers.length > 0 ? <div>{t("refusedWorkers", workers.join(", "))}</div> : null}
				<LoadingStatus label={checking.pending || finishing.pending ? t(waiting) : undefined} />
				{done ? <output data-tasks-finished>{t("finished")}</output> : null}
				<ErrorLine text={checking.error ?? finishing.error} />
				{report === undefined || done ? (
					<Stack direction="row">
						<Button hierarchy={done ? "primary" : "tertiary"} onClick={sheet.close}>
							{t(done ? "done" : "close")}
						</Button>
					</Stack>
				) : (
					<Left
						later={t("keepGoing")}
						onCancel={sheet.close}
						onFinish={finish}
						pending={finishing.pending}
						report={report}
					/>
				)}
			</Stack>
		</SheetFrame>
	);
}
