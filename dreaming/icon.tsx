// A crescent moon with two stars.

import { type Cell, type IconProps, MosaicIcon } from "../shared/icon.tsx";

const CELLS: readonly Cell[] = [
	[40, 16, 5, "yellow"],
	[46, 28, 5, "coral"],
	[34, 25, 4, "blue"],
];

export function DreamingIcon(props: IconProps) {
	return <MosaicIcon {...props} cells={CELLS} wire={<path d="M29 14A20 20 0 1 0 51 42A17 17 0 0 1 29 14Z" />} />;
}
