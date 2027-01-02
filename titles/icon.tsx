// A line of writing under a lit spark.

import { type Cell, type IconProps, MosaicIcon } from "../shared/icon.tsx";

const CELLS: readonly Cell[] = [
	[42, 14, 6, "yellow"],
	[34, 20, 4, "coral"],
];

export function TitlesIcon(props: IconProps) {
	return <MosaicIcon {...props} cells={CELLS} wire={<path d="M15 34H49M15 45H37" />} />;
}
