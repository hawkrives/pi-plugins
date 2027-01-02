// The signs plugins have for a session (`session-sign.ts`), after its name.
import { Components, useRegistry } from "@earendil-works/pi-roam/v1/web";
import { type ComponentType, useMemo } from "react";
import styles from "./rail.module.css";
import { SESSION_SIGNS, type SessionSignProps } from "./session-sign.ts";

export function SessionSigns({ session }: { readonly session: string }) {
	const registered = useRegistry(Components);
	const signs = useMemo(
		() =>
			[...(registered ?? [])].flatMap(([name, { value }]) =>
				name.startsWith(SESSION_SIGNS)
					? [{ name, From: value.component as unknown as ComponentType<SessionSignProps> }]
					: [],
			),
		[registered],
	);
	return signs.map(({ name, From }) => (
		<From key={name} session={session}>
			{(sign) =>
				sign === undefined ? null : (
					<span aria-label={sign.says} className={styles.sign} data-studio-sign="" role="img" title={sign.says}>
						<sign.Icon />
					</span>
				)
			}
		</From>
	));
}
