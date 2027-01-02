// The faces plugins gave their own sessions (`own-face.ts`), asked one after another.
import { Components, useRegistry } from "@earendil-works/pi-roam/v1/web";
import { type ComponentType, type ReactNode, useMemo } from "react";
import { OWN_FACES, type OwnFaceProps } from "./own-face.ts";

export function OwnFace({ children, ...of }: OwnFaceProps): ReactNode {
	const registered = useRegistry(Components);
	const faces = useMemo(
		() =>
			[...(registered ?? [])].flatMap(([name, { value }]) =>
				name.startsWith(OWN_FACES) ? [value.component as unknown as ComponentType<OwnFaceProps>] : [],
			),
		[registered],
	);
	return faces.reduceRight<OwnFaceProps["children"]>(
		(rest, Face) => (face) => (face === undefined ? <Face {...of}>{rest}</Face> : rest(face)),
		children,
	)(undefined);
}
