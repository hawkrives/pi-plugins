// The service worker a device runs for alerts, on a path of its own beside Pi Roam's (which takes no pushes).

export const PUSH_WORKER_PATH = "/_alerts/sw.js";
export const PUSH_SCOPE = "/_alerts/";

export const PUSH_WORKER = `self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("push", (event) => {
	const { notification } = event.data.json();
	event.waitUntil(
		self.registration.showNotification(notification.title, { body: notification.body, data: notification.navigate }),
	);
});
self.addEventListener("notificationclick", (event) => {
	event.notification.close();
	event.waitUntil(self.clients.openWindow(event.notification.data));
});
`;
