// A page of steps, and a tick at the one that was read last.

import { type Cell, type IconProps, MosaicIcon } from "../shared/icon.tsx";

const CELLS: readonly Cell[] = [
	[18, 19, 5, "yellow"],
	[18, 28, 5, "coral"],
	[18, 37, 5, "blue"],
];

export function PlanReviewIcon(props: IconProps) {
	return (
		<MosaicIcon
			{...props}
			cells={CELLS}
			wire={
				<path d="M46 27V15A3 3 0 0 0 43 12H15A3 3 0 0 0 12 15V47A3 3 0 0 0 15 50H27M28 22H39M28 31H35M33 44L39 50L52 36" />
			}
		/>
	);
}
