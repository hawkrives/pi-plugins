// The frame of the plugins' icons, in the "Pi Mosaic & Wire" form of rcarmo/pi-roam-plugins (MIT, Rui Carmo): a line
// drawing with a few lit cells, both inside 11 to 53 of a 64 square. Small, it leaves out the tile and stands beside
// Pi Roam's own icons in the text's colour.

import type { ReactNode, SVGProps } from "react";

const CELLS = {
	coral: "var(--semantic-color-logo-symbol-1, #E26B63)",
	yellow: "var(--semantic-color-logo-symbol-2, #DC9D26)",
	blue: "var(--semantic-color-logo-symbol-4, #3683AA)",
} as const;

/** A lit cell: its corner, its size and its colour. */
export type Cell = readonly [x: number, y: number, size: number, colour: keyof typeof CELLS];

export type IconProps = SVGProps<SVGSVGElement> & { readonly size?: number };

export function MosaicIcon({
	size = 20,
	wire,
	cells,
	...props
}: IconProps & { readonly wire: ReactNode; readonly cells: readonly Cell[] }) {
	const small = size <= 24;
	return (
		<svg
			aria-hidden="true"
			fill="none"
			focusable="false"
			height={size}
			viewBox={small ? "8 8 48 48" : "0 0 64 64"}
			width={size}
			xmlns="http://www.w3.org/2000/svg"
			{...props}
		>
			{small ? null : (
				<rect
					fill="var(--semantic-color-background-surface, #F7F7F5)"
					height="60"
					rx="14"
					stroke="var(--semantic-color-border-secondary, #D4D7DF)"
					strokeWidth="1.5"
					width="60"
					x="2"
					y="2"
				/>
			)}
			<g stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth={small ? 2.6 : 1.8}>
				{wire}
			</g>
			{cells.map(([x, y, side, colour]) => (
				<rect fill={CELLS[colour]} height={side} key={`${x},${y}`} rx="0.8" width={side} x={x} y={y} />
			))}
		</svg>
	);
}
