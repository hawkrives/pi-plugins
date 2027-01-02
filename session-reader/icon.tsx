// A page under a magnifying glass.

import { type Cell, type IconProps, MosaicIcon } from "../shared/icon.tsx";

const CELLS: readonly Cell[] = [
	[19, 19, 5, "blue"],
	[25, 19, 5, "yellow"],
	[19, 25, 5, "coral"],
];

export function ReaderIcon(props: IconProps) {
	return (
		<MosaicIcon
			{...props}
			cells={CELLS}
			wire={<path d="M31 51H13V13H39V23M44 38A10 10 0 1 1 24 38A10 10 0 0 1 44 38ZM41 45L51 53" />}
		/>
	);
}
