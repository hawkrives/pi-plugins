// A flask, and three measures that fall.

import { type Cell, type IconProps, MosaicIcon } from "../shared/icon.tsx";

const CELLS: readonly Cell[] = [
	[22, 41, 5, "coral"],
	[30, 41, 5, "yellow"],
	[38, 41, 5, "blue"],
];

export function AutoresearchIcon(props: IconProps) {
	return (
		<MosaicIcon
			{...props}
			cells={CELLS}
			wire={<path d="M24 12H40M27 12V25L13 47A4 4 0 0 0 16.500 53H47.500A4 4 0 0 0 51 47L37 25V12M20 36H44" />}
		/>
	);
}
