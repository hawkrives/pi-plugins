// The Tasks project in the coding app's sidebar, its workers under their coordinator. Pi's rail nests no session under
// another, so this draws the rail's own Places tree once more, over a model that lists the Tasks project alone and puts
// each worker after its coordinator; all else in the project, and every row, stays Pi's. A style indents the workers and
// hides the project in Pi's own tree. Both go by names Pi doesn't promise (`data-coding-item`, `data-coding-places`,
// `data-coding-fold`, `--rail-row-start`, `--rail-step`): where a Pi renames them, Tasks shows twice or its workers stand flat, and nothing
// is lost. Who may not see the tasks has Pi's own tree.

import { arr, type IdOf, PI_WORKSPACE, str, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { plugin, useHeld, usePageSlot, useThing } from "@earendil-works/pi-roam/v1/web";
import type { CodingRailSection, RailModel } from "@earendil-works/pi-roam/v1/web/coding";
import { type CSSProperties, useLayoutEffect, useMemo } from "react";
import { type Task, TasksHome, TasksKind } from "./contract.ts";
import { type Nested, nested } from "./nest.ts";
import { tasksPlugin } from "./plugin.ts";

const HOME_READ = ["thing"] as const;
const READ = ["tasks", "project"] as const;

/** The rail's own tree of places. */
const PLACES = "pi.coding.places";

/** The coordinators whose workers the person folded away, kept on this device as the rail keeps its own folds. */
const Folded = plugin(tasksPlugin.name).pageSlot<readonly string[]>("folded-coordinators", {
	initial: [],
	stored: { version: 1, schema: arr(str()) },
});

const NO_THINGS = { kind: "ready", content: [], here: [], above: [], aboveCount: 0, hidden: [] } as const;

/** Where a worker's row starts: one of the rail's steps further in. */
const STARTS = { "--tasks-worker-start": "calc(var(--rail-row-start) + var(--rail-step))" } as CSSProperties;

type RailProps = { readonly root: WorkspaceId; readonly model: RailModel };
type Places = CodingRailSection["component"];

export function TasksRail({ root, model }: RailProps) {
	const home = useHeld(TasksHome, {}, HOME_READ);
	const id = home.kind === "ready" ? home.held.data.thing : "";
	const tasks = useThing(TasksKind, PI_WORKSPACE, id === "" ? undefined : (id as IdOf<typeof TasksKind>), READ);
	const level = model.source.useLevel(root, model.rootPath);
	const Places = model.sections.find(({ part }) => part === PLACES)?.component;
	if (tasks.kind !== "ready" || level.kind !== "ready" || Places === undefined) return null;
	const project = level.value.children?.find(({ workspace }) => workspace === tasks.held.data.project)?.workspace;
	// Not made yet, put away, or moved to another place.
	if (project === undefined) return null;
	return <Project model={model} Places={Places} project={project} root={root} tasks={tasks.held.data.tasks} />;
}

function Project({
	root,
	model,
	project,
	tasks,
	Places,
}: RailProps & { readonly project: WorkspaceId; readonly tasks: readonly Task[]; readonly Places: Places }) {
	const [folded, setFolded] = usePageSlot(Folded);
	const path = useMemo(() => [...model.rootPath, project], [model.rootPath, project]);
	// The tree gives the model no pinned sessions: read here, for a pinned coordinator.
	const level = model.source.useLevel(project, path);
	const held = level.kind === "ready" ? level.value : undefined;
	const above = useMemo(
		() => new Map(tasks.flatMap((task) => (task.coordinator ? [[task.session, task.coordinator] as const] : []))),
		[tasks],
	);
	const nesting = useMemo(() => {
		const all = held === undefined ? [] : model.level(held).sessions;
		return nested(all, all, above, new Set(folded));
	}, [model, held, above, folded]);
	const own = useMemo((): RailModel => {
		const { coordinators } = nesting;
		return {
			...model,
			level: (asked) => {
				const shown = model.level(asked);
				if (shown.workspace === root)
					return { ...shown, sessions: [], places: shown.places.filter(({ workspace }) => workspace === project) };
				if (shown.workspace !== project || held === undefined) return shown;
				const all = model.level(held).sessions;
				return { ...shown, sessions: nested(shown.sessions, all, above, new Set(folded)).sessions };
			},
			things: (workspace, ...rest) => (workspace === root ? NO_THINGS : model.things(workspace, ...rest)),
			look: (row) => {
				const look = model.look(row);
				return coordinators.has(row.workspace) ? { ...look, lead: "disclosure" } : look;
			},
			toggle: (workspace, open) => {
				if (!coordinators.has(workspace)) return model.toggle(workspace, open);
				// Those that have no task any more go with the change.
				const others = folded.filter((each) => each !== workspace && tasks.some(({ session }) => session === each));
				setFolded(open ? others : [...others, workspace]);
			},
			state: {
				...model.state,
				useOpening: openings(model, coordinators, folded),
			},
		};
	}, [model, root, project, held, above, folded, setFolded, nesting, tasks]);
	useStyles(styles(project, nesting));
	return (
		<div data-tasks-rail style={STARTS}>
			<Places model={own} root={root} />
		</div>
	);
}

/** How each row's fold stands: a coordinator's as the person left it here, any other's as the rail has it. */
function openings(model: RailModel, coordinators: ReadonlySet<string>, folded: readonly string[]) {
	return function useOpening(workspace: WorkspaceId) {
		// Asked for a coordinator too: a row may become one, and a component's hooks may not change.
		const opening = model.state.useOpening(workspace);
		if (!coordinators.has(workspace)) return opening;
		return folded.includes(workspace) ? "folded" : "person";
	};
}

const item = (id: string) => `[data-coding-item="${CSS.escape(id)}"]`;

/** Hides the project in the rail's own tree, indents the workers, and keeps the arrow of a folded coordinator in sight. */
function styles(project: string, { workers, coordinators }: Nested<unknown>): string {
	const folds = [...coordinators].map((id) => `[data-coding-fold="${CSS.escape(id)}"] > [aria-hidden]`);
	return `
		[data-coding-places] ${item(project)}:not([data-tasks-rail] *) { display: none; }
		[data-tasks-rail] :is(${[...workers].map(item).join()}) { --rail-row-start: var(--tasks-worker-start); }
		[data-tasks-rail] :is(${folds.join()}) { display: inline-flex; }`;
}

/** Rules for the page while mounted, set before it is painted. Pi's content policy refuses a `<style>`. */
function useStyles(rules: string): void {
	useLayoutEffect(() => {
		const sheet = new CSSStyleSheet();
		sheet.replaceSync(rules);
		document.adoptedStyleSheets.push(sheet);
		return () => {
			document.adoptedStyleSheets = document.adoptedStyleSheets.filter((each) => each !== sheet);
		};
	}, [rules]);
}
