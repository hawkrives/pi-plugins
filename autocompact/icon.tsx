// Two bars compressing inward toward a center line.

import { type Cell, type IconProps, MosaicIcon } from "../shared/icon.tsx";

const CELLS: readonly Cell[] = [
	[28, 29, 4, "coral"],
	[32, 29, 4, "yellow"],
];

export function AutocompactIcon(props: IconProps) {
	return (
		<MosaicIcon
			{...props}
			cells={CELLS}
			wire={<path d="M16 32H25M39 32H48M32 14V24M27 20L32 25L37 20M32 50V40M27 44L32 39L37 44" />}
		/>
	);
}
