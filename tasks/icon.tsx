// One line of work that runs into several repositories.

import { type Cell, type IconProps, MosaicIcon } from "../shared/icon.tsx";

const CELLS: readonly Cell[] = [
	[44, 13, 6, "coral"],
	[44, 29, 6, "yellow"],
	[44, 45, 6, "blue"],
];

export function TasksIcon(props: IconProps) {
	return (
		<MosaicIcon
			{...props}
			cells={CELLS}
			wire={
				<>
					<circle cx="17" cy="32" r="5" />
					<path d="M22 32H39M28 32V20A4 4 0 0 1 32 16H39M28 32V44A4 4 0 0 0 32 48H39" />
				</>
			}
		/>
	);
}
