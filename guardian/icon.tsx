// A shield with a lit check.

import { type Cell, type IconProps, MosaicIcon } from "../shared/icon.tsx";

const CELLS: readonly Cell[] = [
	[24, 31, 4, "yellow"],
	[28, 35, 4, "yellow"],
	[32, 31, 4, "blue"],
	[36, 27, 4, "blue"],
];

export function GuardianIcon(props: IconProps) {
	return (
		<MosaicIcon
			{...props}
			cells={CELLS}
			wire={<path d="M32 12L49 18V32C49 42 42 49 32 53C22 49 15 42 15 32V18Z" />}
		/>
	);
}
