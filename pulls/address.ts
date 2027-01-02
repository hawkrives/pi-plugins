// Where a link in a description leads that names no host: on the forge it starts from there.

/** `undefined`: it isn't such a link. `home`: the project's page. */
export function addressIn(home: string, link: string): string | undefined {
	if (!/^\/(?!\/)/.test(link)) return undefined;
	// GitLab writes an uploaded file's link from its project.
	return link.startsWith("/uploads/") ? `${home}${link}` : new URL(link, home).href;
}
