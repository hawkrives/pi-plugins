import assert from "node:assert/strict";
import { test } from "node:test";
import { runInNewContext } from "node:vm";
import { PAGE_SIGN_IN_STORAGE, SIGN_IN_STORAGE } from "@earendil-works/pi-roam/v1";
import { signedOutScript } from "../signed-out.ts";

/** A page's storage, as far as the script uses it. */
class Storage {
	readonly #kept = new Map<string, string>();
	getItem = (key: string) => this.#kept.get(key) ?? null;
	setItem = (key: string, value: string) => void this.#kept.set(key, value);
	removeItem = (key: string) => void this.#kept.delete(key);
}

/** Loads the signed-out page with this browser's and this tab's storage: whether it reloaded, and its buttons. */
async function load(localStorage: Storage, sessionStorage: Storage, status = 200) {
	const buttons: { textContent: string; press: () => void }[] = [];
	let reloaded = false;
	runInNewContext(signedOutScript("Sign in"), {
		localStorage,
		sessionStorage,
		fetch: async () => Response.json({ token: "t" }, { status }),
		location: {
			reload: () => {
				reloaded = true;
			},
		},
		document: {
			createElement: () => ({
				style: {},
				addEventListener(this: { press: () => void }, _type: string, press: () => void) {
					this.press = press;
				},
			}),
			body: { append: (button: (typeof buttons)[number]) => buttons.push(button) },
		},
	});
	const settle = () => new Promise((resolve) => setTimeout(resolve, 10));
	await settle();
	return { buttons, settle, reloaded: () => reloaded };
}

test("a new browser signs in as the page opens", async () => {
	const local = new Storage();
	const page = await load(local, new Storage());
	assert.equal(local.getItem(SIGN_IN_STORAGE), "t");
	assert.ok(page.reloaded());
});

test("someone tsnsrv doesn't call the owner sees nothing", async () => {
	const local = new Storage();
	const page = await load(local, new Storage(), 403);
	assert.equal(local.getItem(SIGN_IN_STORAGE), null);
	assert.ok(!page.reloaded());
	assert.equal(page.buttons.length, 0);
});

test("after signing out it waits for a press, also in a new tab", async () => {
	const local = new Storage();
	const tab = new Storage();
	tab.setItem(PAGE_SIGN_IN_STORAGE, "old");
	await load(local, tab);
	assert.equal(local.getItem(SIGN_IN_STORAGE), null);
	const page = await load(local, new Storage());
	assert.equal(local.getItem(SIGN_IN_STORAGE), null);
	page.buttons[0]?.press();
	await page.settle();
	assert.equal(local.getItem(SIGN_IN_STORAGE), "t");
	assert.ok(page.reloaded());
});
