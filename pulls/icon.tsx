// A page of text, and a branch that joins it.

import { type Cell, type IconProps, MosaicIcon } from "../shared/icon.tsx";

const CELLS: readonly Cell[] = [
	[13, 12, 6, "blue"],
	[13, 46, 6, "coral"],
	[46, 46, 6, "yellow"],
];

export function PullsIcon(props: IconProps) {
	return (
		<MosaicIcon
			{...props}
			cells={CELLS}
			wire={<path d="M16 21V43M49 43V29A7 7 0 0 0 42 22H29M36 15L29 22L36 29" />}
		/>
	);
}
