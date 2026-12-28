// A gauge's bars of different heights.

import { type Cell, type IconProps, MosaicIcon } from "../shared/icon.tsx";

const CELLS: readonly Cell[] = [
	[17, 38, 6, "blue"],
	[29, 27, 6, "yellow"],
	[41, 16, 6, "coral"],
];

export function QuotaIcon(props: IconProps) {
	return <MosaicIcon {...props} cells={CELLS} wire={<path d="M13 52H51M20 47V49M32 36V49M44 25V49" />} />;
}
