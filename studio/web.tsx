// The studio on the page: the look (style sheets), and the parts of Pi's it draws its own way, each a token Pi offers.
import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { messages as piMessages } from "@earendil-works/pi-roam/v1/coding";
import { messages as transcriptMessages } from "@earendil-works/pi-roam/v1/transcript";
import { appView, Components, command, componentOf, PageView, PiMark, pageHold } from "@earendil-works/pi-roam/v1/web";
import { TitleBarView } from "@earendil-works/pi-roam/v1/web/chrome";
import { CodingScreenTitle, RailFootView, RailView, SessionStripView } from "@earendil-works/pi-roam/v1/web/coding";
import { PaneTab, PaneTabBar } from "@earendil-works/pi-roam/v1/web/layout";
import { preferenceView } from "@earendil-works/pi-roam/v1/web/preferences";
import { composerPart, SenderLine, WorkingMark } from "@earendil-works/pi-roam/v1/web/transcript";
import "./idle.ts";
import { AddressesSaid } from "./addresses-said.ts";
import { ChatsKept } from "./ahead.ts";
import { AnswerFootAsked } from "./answer-foot.ts";
import { StudioBar } from "./bar.tsx";
import { BarColour } from "./bar-colour.ts";
import { ChatFoot } from "./chat-foot.tsx";
import { GoHome, NextWaiting } from "./commands.ts";
import { Face } from "./creature.tsx";
import { SaysDone } from "./done.tsx";
import { FieldGoesOn } from "./field.ts";
import { StudioFoot } from "./foot.tsx";
import { SessionFace } from "./session-face.ts";
import "./asks.module.css";
import "./ground.module.css";
import { GlobalsStandAlone } from "./globals.ts";
import { HomeKept, HomeView } from "./home.tsx";
import "./inbox.module.css";
import { KeptRow } from "./kept-row.ts";
import { KeyboardMark } from "./keyboard.ts";
import { LineShown } from "./line-shown.ts";
import { LineSwitch } from "./line-switch.tsx";
import { messages } from "./messages.ts";
import "./parts.module.css";
import "./places.module.css";
import { ActsSources } from "./acts-kept.tsx";
import { HomeStandIn } from "./home-stand-in.ts";
import { TerminalNames } from "./names.ts";
import { PageKept } from "./page-kept.tsx";
import { Pictures } from "./pictures.tsx";
import { StudioHome, studioPlugin } from "./plugin.ts";
import { QuietRuns, QuietSender } from "./quiet.tsx";
import { StudioRail } from "./rail.tsx";
import { SheetsMove } from "./sheets.ts";
import { SlideOver } from "./slide.ts";
import { StudioScreenTitle, StudioStrip } from "./strip.tsx";
import { StudioTab, StudioTabBar } from "./tabs.tsx";
import "./terminals.module.css";
import { ThinIcons } from "./thin.ts";
import "./tokens.module.css";
import { StudioWorking } from "./working.tsx";

/** Home is Pi's own: its mark, where an app has its icon. */
const PiHome = () => <PiMark size={20} />;

export default defineFacet((_host, self) => {
	self.contribute(Components, [
		componentOf(PageView, PageKept, { replaces: true }),
		componentOf(TitleBarView, StudioBar, { replaces: true }),
		componentOf(RailView, StudioRail, { replaces: true }),
		componentOf(RailFootView, StudioFoot, { replaces: true }),
		componentOf(CodingScreenTitle, StudioScreenTitle, { replaces: true }),
		componentOf(SessionStripView, StudioStrip, { replaces: true }),
		componentOf(PaneTabBar, StudioTabBar, { replaces: true }),
		componentOf(PaneTab, StudioTab, { replaces: true }),
		componentOf(WorkingMark, StudioWorking, { replaces: true }),
		componentOf(SenderLine, QuietSender, { replaces: true }),
		componentOf(SessionFace, Face),
	]);
	// Not listed: where a person picks an app, Pi's own Home is the one there is, and it leads here (`places.ts`).
	appView(self, {
		id: StudioHome,
		title: piMessages.message("home"),
		icon: PiHome,
		component: HomeView,
		listed: false,
	});
	composerPart(self, { slot: "attach", part: studioPlugin.id("chat-foot"), component: ChatFoot });
	command(self, GoHome);
	command(self, NextWaiting);
	preferenceView(self, {
		preference: LineShown,
		title: messages.message("lineShown"),
		description: messages.message("lineShownHint"),
		group: transcriptMessages.message("detailGroup"),
		component: LineSwitch,
	});
	pageHold(self, HomeStandIn);
	pageHold(self, BarColour);
	pageHold(self, HomeKept);
	pageHold(self, ActsSources);
	pageHold(self, ChatsKept);
	pageHold(self, GlobalsStandAlone);
	pageHold(self, SheetsMove);
	pageHold(self, SlideOver);
	pageHold(self, SaysDone);
	pageHold(self, KeyboardMark);
	pageHold(self, FieldGoesOn);
	pageHold(self, TerminalNames);
	pageHold(self, Pictures);
	pageHold(self, AddressesSaid);
	pageHold(self, QuietRuns);
	pageHold(self, AnswerFootAsked);
	pageHold(self, KeptRow);
	pageHold(self, ThinIcons);
	self.contribute(Translations, messages.translations);
});
