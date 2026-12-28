// A branch that joins the main line, and the pipeline's three results.

import { type Cell, type IconProps, MosaicIcon } from "../shared/icon.tsx";

const CELLS: readonly Cell[] = [
	[44, 13, 6, "coral"],
	[44, 29, 6, "yellow"],
	[44, 45, 6, "blue"],
];

export function MrWatchIcon(props: IconProps) {
	return (
		<MosaicIcon
			{...props}
			cells={CELLS}
			wire={
				<>
					<circle cx="19" cy="17" r="4" />
					<circle cx="19" cy="47" r="4" />
					<path d="M19 21V43M36 47V30A13 13 0 0 0 23 17" />
				</>
			}
		/>
	);
}
