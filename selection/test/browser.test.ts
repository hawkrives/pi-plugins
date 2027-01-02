// The menu as a person meets it: a session in Coding, an answer, words selected with the mouse, by touch and with keys.
// Skipped without PI_ROAM_BROWSER_TESTS=1 and CHROMIUM_BIN; SELECTION_SHOTS=<folder> keeps screenshots.
import assert from "node:assert/strict";
import { join } from "node:path";
import { it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { CodingApp } from "@earendil-works/pi-roam/v1/coding";
import { makeWorkspace, Things } from "@earendil-works/pi-roam/v1/server";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
	BROWSER_SKIP,
	DESKTOP,
	ids,
	openPage,
	owner,
	PHONE,
	TEST_MODEL_PROVIDER,
	testModelProvider,
} from "@earendil-works/pi-roam/v1/testing";
import { installedForFile } from "../../tasks/test/installed.ts";

const at = (path: string) => fileURLToPath(new URL(path, import.meta.url));
const BOX = "[data-coding-session] [data-message]";
const MENU = `document.querySelector('[data-tung-selection][data-placed="true"]')`;
const NONE = `document.querySelector("[data-tung-selection]") === null`;
const way = (name: string) => `[data-tung-selection-way="${name}"]`;

const ANSWER = [
	"Two changes the PR doesn't mention:",
	"- **Thumbnails get taller**, from 39 to 54 px on desktop.\n- **Mouse users lose the bar they could drag.** A plain mouse wheel never scrolled the row, even on trunk. The next arrow and clicking a half-hidden thumbnail still reach every image.",
	"Smaller points:",
	"3. Read [the guide](https://example.com/guide) first\n4. Then run `npm test`\n   - on a phone\n   - on a desktop",
	"```ts\nconst a = 1;\n\nconst b = `x`;\n```",
	"| Part | Size |\n| --- | --- |\n| Row | 54 |\n| Bar | 0 |",
	"The last paragraph.",
].join("\n\n");

const OTHERS = await installedForFile(["studio", "replies"]);

for (const others of [[], OTHERS])
	it(`acts on selected words${others.length ? " beside the other plugins" : ""}`, { skip: BROWSER_SKIP }, async () => {
		const page = await openPage(
			{
				plugins: [at("../"), ...others, TEST_MODEL_PROVIDER],
				as: owner,
				viewport: DESKTOP,
				colorScheme: "dark",
			},
			context,
		);
		const { browser, server } = page;
		const shot = async (name: string) => {
			if (process.env.SELECTION_SHOTS === undefined) return;
			await new Promise((resolve) => setTimeout(resolve, 500));
			await browser.screenshot(join(process.env.SELECTION_SHOTS, `${name}${others.length ? "-all" : ""}.png`));
		};
		const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
		try {
			await page.open(`/?app=${CodingApp}`);
			await browser.wait(`document.querySelector("[data-coding-rail]") !== null`);
			const root = await browser.evaluate<WorkspaceId>(
				`document.querySelector("[data-coding-rail]").dataset.codingRail`,
			);
			const script = [ANSWER, ANSWER, ANSWER];
			const provider = await testModelProvider(server, { workspace: root, by: page.as, script }, context);
			await server.host.root(async (ctx) => {
				const by = { kind: "person", person: page.as.person } as const;
				const model = { provider, model: ids.model("faux-1"), thinking: "off" } as const;
				const input = { workspace: root, name: "Image row", input: { model }, by };
				await makeWorkspace(await ctx.get(Things, {}), SessionWorkspace, input, ctx);
			}, context);
			const row = `[...document.querySelectorAll("[data-coding-sidebar] a")].find((a) => a.textContent.includes("Image row"))`;
			await browser.wait(`${row} !== undefined`);
			await browser.evaluate(`${row}.click()`);
			await browser.type(BOX, "Review the PR, *please*.");
			await browser.click("[data-coding-session] [data-composer-send]");
			await browser.wait(
				`document.querySelector("[data-transcript-answer-foot], [data-transcript-quote]") !== null`,
			);
			await pause(1_200);

			// What is copied, as the clipboard has it.
			await browser.evaluate(
				`window.copied = undefined; window.addEventListener("copy", (event) => { window.copied = undefined; setTimeout(() => {}, 0); }, true); const set = DataTransfer.prototype.setData; DataTransfer.prototype.setData = function (type, value) { if (window.taking) (window.copied ??= {})[type] = value; return set.call(this, type, value); };`,
			);
			const boxText = `document.querySelector(${JSON.stringify(BOX)}).innerText`;
			const body = `[...document.querySelectorAll("[data-transcript-markdown]")].at(-1)`;
			/** The middle of a line's first or last letter of `words`. */
			const edge = (words: string, end: boolean) =>
				browser.evaluate<{ x: number; y: number }>(`(() => {
					const walker = document.createTreeWalker(${body}, NodeFilter.SHOW_TEXT);
					for (let node = walker.nextNode(); node; node = walker.nextNode()) {
						const from = node.data.indexOf(${JSON.stringify(words)});
						if (from < 0) continue;
						const range = document.createRange();
						range.setStart(node, from);
						range.setEnd(node, from + ${words.length});
						const boxes = [...range.getClientRects()];
						const box = ${end} ? boxes.at(-1) : boxes[0];
						return { x: ${end} ? box.right - 0.5 : box.left + 0.5, y: (box.top + box.bottom) / 2 };
					}
				})()`);
			const mouse = (type: string, point: { x: number; y: number }, buttons = 1, clickCount = 1) =>
				browser.call("Input.dispatchMouseEvent", { type, ...point, button: "left", buttons, clickCount });
			const drag = async (from: string, to: string) => {
				// A press on what is still selected would drag it; and the conversation moves as the message box grows and shrinks.
				const aside = await edge("Smaller points:", false);
				await mouse("mousePressed", aside);
				await mouse("mouseReleased", aside, 0);
				await pause(600);
				const [start, end] = [await edge(from, false), await edge(to, true)];
				await mouse("mousePressed", start);
				await mouse("mouseMoved", { x: (start.x + end.x) / 2, y: (start.y + end.y) / 2 });
				await mouse("mouseMoved", end);
				assert.equal(await browser.evaluate(NONE), true, "not while the mouse is down");
				await mouse("mouseReleased", end, 0);
				await browser.wait(`${MENU} !== null`);
			};
			const press = async (name: string) => {
				const { x, y, width, height } = await browser.box(way(name));
				const middle = { x: x + width / 2, y: y + height / 2 };
				await mouse("mousePressed", middle);
				await mouse("mouseReleased", middle, 0);
			};
			/** Selects by the page itself, for what a drag can't say in a line. */
			const select = async (code: string) => {
				await browser.evaluate(`getSelection().removeAllRanges()`);
				await browser.wait(NONE);
				await browser.evaluate(
					`(() => { const body = ${body}; const range = document.createRange(); ${code}; getSelection().addRange(range); })()`,
				);
				await browser.wait(`${MENU} !== null`);
			};
			const copies = async (name: string) => {
				await browser.evaluate("window.taking = true; window.copied = undefined");
				await press(name);
				await browser.wait("window.copied !== undefined");
				const copied = await browser.evaluate<Record<string, string>>("window.copied");
				await browser.wait(`document.querySelector('${way(name)}')?.getAttribute("aria-label") === "Copied"`);
				await browser.wait(NONE);
				await browser.evaluate("window.taking = false");
				return copied;
			};
			const inWindow = async () => {
				const menu = await browser.box("[data-tung-selection]");
				const { width, height } = await browser.evaluate<{ width: number; height: number }>(
					"({ width: innerWidth, height: innerHeight })",
				);
				assert.ok(menu.x >= 0 && menu.y >= 0, "in the window");
				assert.ok(menu.x + menu.width <= width && menu.y + menu.height <= height, "in the window");
				return menu;
			};

			// Dragged over with the mouse: the menu stands above, every way in it, and covers nothing selected.
			await drag("Mouse users", "every image.");
			assert.deepEqual(
				await browser.evaluate(
					`[...document.querySelectorAll("[data-tung-selection-way]")].map((one) => one.dataset.tungSelectionWay)`,
				),
				["quote", "new-session", "copy", "copy-text", "copy-link"],
			);
			const menu = await inWindow();
			assert.ok(menu.y + menu.height <= (await edge("Mouse users", false)).y, "above the selection");
			await shot("desktop");

			// Quoted as it was written, on a line of its own after what is in the box; the caret under it.
			await browser.type(BOX, "Hello");
			await browser.wait(NONE);
			await drag("Mouse users", "every image.");
			await press("quote");
			await browser.wait(`${boxText}.includes("> **Mouse users")`);
			await browser.wait(NONE);
			await browser.call("Input.insertText", { text: "Why?" });
			const said =
				"**Mouse users lose the bar they could drag.** A plain mouse wheel never scrolled the row, even on trunk. The next arrow and clicking a half-hidden thumbnail still reach every image.";
			await browser.wait(`${boxText}.includes("Why?")`);
			const lines = (await browser.evaluate<string>(boxText)).split("\n").filter((line) => line.trim() !== "");
			assert.deepEqual(lines, ["Hello", `> ${said}`, "Why?"]);
			await shot("quoted");
			await browser.evaluate(`document.execCommand("selectAll")`);
			await pause(400);
			assert.equal(await browser.evaluate(NONE), true, "not for the message box's own text");
			await browser.call("Input.insertText", { text: "x" });

			// Copied, formatted and as Markdown; and as its words alone.
			await drag("Mouse users", "every image.");
			const copied = await copies("copy");
			assert.equal(copied["text/plain"], said);
			assert.match(copied["text/html"] ?? "", /^<strong>Mouse users[^<]*<\/strong> A plain/);
			await drag("Mouse users", "every image.");
			const plain = await copies("copy-text");
			assert.deepEqual(plain, { "text/plain": said.replaceAll("**", "") });

			// A whole answer comes back as it was written.
			await select("range.selectNodeContents(body)");
			const whole = await copies("copy");
			assert.equal(whole["text/plain"], ANSWER.replace("```ts", "```"));
			assert.doesNotMatch(whole["text/html"] ?? "", /class|style|button/);
			// From the list's second item; a part of a code block.
			await select(
				`const items = body.querySelector("ol").children; range.setStart(items[1].firstChild, 0); range.setEndAfter(items[1])`,
			);
			assert.match((await copies("copy"))["text/plain"] ?? "", /npm test/);
			await select(`range.selectNodeContents(body.querySelector("pre code"))`);
			assert.equal((await copies("copy"))["text/plain"], "```\nconst a = 1;\n\nconst b = `x`;\n```");

			// Three clicks on the last paragraph.
			// Written in letter by letter, its words are in pieces of their own.
			const last = await browser.evaluate<{ x: number; y: number }>(
				`(() => { const box = [...${body}.querySelectorAll("p")].at(-1).getBoundingClientRect(); return { x: box.left + 8, y: (box.top + box.bottom) / 2 }; })()`,
			);
			for (const clicks of [1, 2, 3]) {
				await mouse("mousePressed", last, 1, clicks);
				await mouse("mouseReleased", last, 0, clicks);
			}
			await browser.wait(`${MENU} !== null`);
			assert.equal((await copies("copy"))["text/plain"], "The last paragraph.");

			// Escape, a click elsewhere and a new selection.
			await drag("Mouse users", "every image.");
			await browser.call("Input.dispatchKeyEvent", { type: "keyDown", key: "Escape", code: "Escape" });
			await browser.wait(NONE);
			// A press elsewhere takes the menu away by itself: on the selected words it leaves the selection until it lifts.
			await drag("Mouse users", "every image.");
			const word = await edge("The next arrow", false);
			await mouse("mousePressed", word);
			assert.equal(await browser.evaluate("getSelection().isCollapsed"), false);
			await browser.wait(NONE);
			await mouse("mouseReleased", word, 0);
			await drag("Mouse users", "every image.");
			// Under the area for files while one is dragged over the conversation.
			const files = (type: string) =>
				browser.evaluate(`(() => {
					const files = new DataTransfer();
					files.items.add(new File(["x"], "plan.txt", { type: "text/plain" }));
					document.querySelector("[data-attach-drop]").dispatchEvent(new DragEvent("${type}", { bubbles: true, cancelable: true, dataTransfer: files }));
				})()`);
			await files("dragover");
			await browser.wait(`!${MENU}.checkVisibility({ visibilityProperty: true })`);
			await files("dragleave");
			await browser.wait(`${MENU}.checkVisibility({ visibilityProperty: true })`);
			await mouse("mousePressed", last);
			await mouse("mouseReleased", last, 0);
			await browser.wait(NONE);
			await pause(400);
			assert.equal(await browser.evaluate(NONE), true);

			// The person's own message, and the link to an answer opens there.
			await browser.evaluate(
				`(() => { const own = document.querySelector("[data-transcript-user]"); const walker = document.createTreeWalker(own, NodeFilter.SHOW_TEXT); let node; do node = walker.nextNode(); while (!node.data.includes("Review")); const range = document.createRange(); range.selectNodeContents(node); getSelection().removeAllRanges(); getSelection().addRange(range); })()`,
			);
			await browser.wait(`${MENU} !== null`);
			assert.match((await copies("copy-text"))["text/plain"] ?? "", /Review the PR/);
			await drag("Mouse users", "every image.");
			const link = (await copies("copy-link"))["text/plain"] ?? "";
			assert.match(link, /^http.*~entry\/\d+/);

			// A new session begins with the quote and where it is from, and sends nothing.
			await drag("Mouse users", "every image.");
			await press("new-session");
			const start = `document.querySelector("[data-coding-start-composer] [data-message]")`;
			await browser.wait(`${start}?.innerText.includes("every image.")`);
			await browser.wait(NONE);
			const begun = await browser.evaluate<string>(`${start}.innerText`);
			assert.match(begun, /^From\s[^>]*Image row[^>]*:\n\n>/);
			assert.ok(begun.includes(`> ${said}`), begun);
			await shot("new-session");
			await browser.click("[data-coding-start-composer] [data-composer-send]");
			await browser.wait(
				`document.querySelector("[data-coding-session] [data-transcript-user] [data-transcript-quoted]")?.textContent.includes("every image.")`,
			);
			await browser.wait(`document.querySelector("[data-transcript-user] [data-mention-copy]") !== null`);
			await shot("new-session-sent");

			await browser.evaluate(`location.href = ${JSON.stringify(link)}`);
			await browser.wait(
				`document.querySelector("[data-transcript-markdown]") !== null && location.href.includes("~entry")`,
			);

			// By touch: under the selection, for a finger, and still there for the tap that takes the selection away.
			await browser.size(PHONE);
			await browser.reload();
			await browser.wait(`document.querySelector("[data-transcript-markdown]") !== null`);
			await pause(1_200);
			await browser.evaluate(
				`(() => { const item = ${body}.querySelector("li:nth-child(2)"); item.scrollIntoView({ block: "center" }); const range = document.createRange(); range.selectNodeContents(item); getSelection().addRange(range); })()`,
			);
			await browser.wait(`${MENU} !== null`);
			await pause(300);
			const phone = await inWindow();
			assert.ok(phone.y >= (await edge("every image.", true)).y, "below the selection");
			assert.ok((await browser.box(way("copy"))).height >= 40, "large enough for a finger");
			await shot("phone");
			const quote = await browser.box(way("quote"));
			const finger = { x: quote.x + quote.width / 2, y: quote.y + quote.height / 2 };
			const touch = (type: string, ...touchPoints: { x: number; y: number }[]) =>
				browser.call("Input.dispatchTouchEvent", { type, touchPoints });
			await touch("touchStart", finger);
			await browser.evaluate("getSelection().removeAllRanges()");
			await touch("touchEnd");
			await browser.wait(`${boxText}.includes("> **Mouse users")`);
			await browser.wait(NONE);
			await shot("phone-quoted");
			assert.equal(await browser.evaluate("document.documentElement.scrollWidth <= innerWidth"), true);
			assert.deepEqual(browser.errors, []);
			assert.deepEqual(server.errors, []);
		} finally {
			await page.close(context);
		}
	});
