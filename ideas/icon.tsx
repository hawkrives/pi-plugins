// A light bulb.

import { type Cell, type IconProps, MosaicIcon } from "../shared/icon.tsx";

const CELLS: readonly Cell[] = [
	[26, 22, 5, "yellow"],
	[32, 22, 5, "coral"],
	[26, 28, 5, "coral"],
	[32, 28, 5, "yellow"],
];

export function IdeasIcon(props: IconProps) {
	return (
		<MosaicIcon
			{...props}
			cells={CELLS}
			wire={<path d="M25 43C25 38 18 36 18 27A14 14 0 0 1 46 27C46 36 39 38 39 43ZM26 48H38M29 53H35" />}
		/>
	);
}
