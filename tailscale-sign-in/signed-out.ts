// The signed-out page's script. It signs in at once, unless this browser was signed in before: this tab still holds
// its sign-in's token then, and signing out would otherwise sign straight in again. A token the server refuses at once
// ends there too, so it can't loop.

import { PAGE_SIGN_IN_STORAGE, SIGN_IN_STORAGE } from "@earendil-works/pi-roam/v1";

export function signedOutScript(label: string): string {
	return `(() => {
	const ROUTE = "/_pi-roam/sign-in/tailscale/";
	const LEFT = "natsume.tailscale-sign-in.left";
	if (sessionStorage.getItem(${JSON.stringify(PAGE_SIGN_IN_STORAGE)}) !== null) localStorage.setItem(LEFT, "1");
	const signIn = async () => {
		const response = await fetch(ROUTE, { method: "POST" });
		if (!response.ok) return;
		const { token } = await response.json();
		localStorage.setItem(${JSON.stringify(SIGN_IN_STORAGE)}, token);
		localStorage.removeItem(LEFT);
		location.reload();
	};
	const offer = () => {
		const button = document.createElement("button");
		button.textContent = ${JSON.stringify(label)};
		Object.assign(button.style, {
			position: "fixed",
			insetInline: "16px",
			insetBlockEnd: "calc(24px + env(safe-area-inset-bottom, 0px))",
			marginInline: "auto",
			maxInlineSize: "320px",
			minBlockSize: "48px",
			border: "0",
			borderRadius: "var(--semantic-dimension-radius-small)",
			background: "var(--semantic-color-background-fill-primary)",
			color: "var(--semantic-color-text-on-primary-fill)",
			font: "var(--semantic-typography-ui-primary)",
			cursor: "pointer",
		});
		button.addEventListener("click", () => {
			button.disabled = true;
			signIn().catch(() => {}).finally(() => { button.disabled = false; });
		});
		document.body.append(button);
	};
	const start = async () => {
		if (!(await fetch(ROUTE)).ok) return;
		if (localStorage.getItem(LEFT) === null) await signIn();
		else if (document.body) offer();
		else document.addEventListener("DOMContentLoaded", offer, { once: true });
	};
	start().catch(() => {});
})();`;
}
