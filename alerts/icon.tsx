// A bell.

import { type Cell, type IconProps, MosaicIcon } from "../shared/icon.tsx";

const CELLS: readonly Cell[] = [
	[26, 26, 5, "coral"],
	[32, 26, 5, "yellow"],
	[29, 32, 5, "blue"],
];

export function AlertsIcon(props: IconProps) {
	return (
		<MosaicIcon
			{...props}
			cells={CELLS}
			wire={
				<path d="M16 43C21 39 20 33 20 27A12 12 0 0 1 44 27C44 33 43 39 48 43ZM32 11V15M27 49A5 5 0 0 0 37 49" />
			}
		/>
	);
}
