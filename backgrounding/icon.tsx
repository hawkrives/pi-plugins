// A terminal's prompt, and behind it the window that works on.

import { type Cell, type IconProps, MosaicIcon } from "../shared/icon.tsx";

const CELLS: readonly Cell[] = [
	[38, 40, 5, "coral"],
	[32, 40, 5, "yellow"],
];

export function BackgroundingIcon(props: IconProps) {
	return (
		<MosaicIcon
			{...props}
			cells={CELLS}
			wire={
				<path d="M20 20V15A3 3 0 0 1 23 12H49A3 3 0 0 1 52 15V35A3 3 0 0 1 49 38H46M12 23H46V50H12ZM18 31L23 35L18 39" />
			}
		/>
	);
}
