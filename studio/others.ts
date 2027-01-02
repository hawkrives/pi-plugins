// Whose a place is, by its kind's name. Plain data. What a place itself says it opens with (`opensWith`) would say it
// better, but a place made before its plugin said so has none, and its sessions would come to Home.

/** The one of `apps` ("tung.tutor.app") whose plugin made places of `kind` ("tung.tutor.space"); `undefined`: none did. */
export function appOfPlace<App extends string>(kind: string, apps: readonly App[]): App | undefined {
	const plugin = kind.slice(0, kind.lastIndexOf(".") + 1);
	return plugin === "" ? undefined : apps.find((app) => app.startsWith(plugin));
}
