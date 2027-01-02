// A creature on the page, and the tile it lives in. Asleep it is grey with its eyes shut; working it walks; wanting the
// person it stands lit on its own colour. The state is said in words by whoever places it: a creature is decoration.
import { type CSSProperties, useRef } from "react";
import styles from "./creature.module.css";
import { creatureOf } from "./creature.ts";
import { type Stand, useStand } from "./flight.tsx";
import { OwnFace } from "./own-faces.tsx";
import type { SessionFaceProps } from "./session-face.ts";

export type Mood = "asleep" | "working" | "wants" | "failed";

export function Creature({ id, mood }: { readonly id: string; readonly mood: Mood }) {
	const { body, eyes, lids, steps } = creatureOf(id);
	return (
		<svg
			aria-hidden="true"
			className={styles.creature}
			data-mood={mood}
			shapeRendering="crispEdges"
			viewBox="0 0 8 8"
		>
			<g className={styles.figure}>
				<path d={body} />
				{mood === "asleep" ? <path d={eyes} /> : null}
				<path className={styles.lids} d={lids} />
				<path className={styles.first} d={steps[0]} />
				<path className={styles.second} d={steps[1]} />
			</g>
		</svg>
	);
}

/** Where a session's creature will be: its tile, and a plus as thin as the other icons. */
export function EmptyTile() {
	return (
		<span aria-hidden="true" className={`${styles.tile} ${styles.empty}`} data-studio-empty="">
			<svg aria-hidden="true" viewBox="0 0 10 10">
				<path d="M5 .7v8.6M.7 5h8.6" stroke="currentColor" strokeLinecap="round" strokeWidth="1.35" />
			</svg>
		</span>
	);
}

/**
 * `size` is the creature's, in pixels: a multiple of 8 keeps its pixels whole. The tile is that and its padding. With
 * `stand` it stands for its session, and comes there from where it stood on the page before (`flight.tsx`).
 */
export function CreatureTile({
	id,
	mood,
	size = 16,
	stand,
	className,
}: {
	readonly id: string;
	readonly mood: Mood;
	readonly size?: number;
	readonly stand?: Stand | undefined;
	readonly className?: string | undefined;
}) {
	const tile = useRef<HTMLSpanElement>(null);
	useStand(tile, id, stand);
	const { color, beat } = creatureOf(id);
	const style: CSSProperties & Record<`--${string}`, string | number> = { "--size": `${size}px`, "--beat": beat };
	return (
		<OwnFace mood={mood} session={id} size={size * 1.375}>
			{(face) => (
				<span
					className={className === undefined ? styles.tile : `${styles.tile} ${className}`}
					data-color={color}
					data-mood={mood}
					data-studio-own={face === undefined ? undefined : ""}
					data-studio-creature=""
					ref={tile}
					style={style}
				>
					{face ?? <Creature id={id} mood={mood} />}
				</span>
			)}
		</OwnFace>
	);
}

/** What Studio gives other plugins (`session-face.ts`). */
export function Face({ session, mood, size = 24 }: SessionFaceProps) {
	return <CreatureTile id={session} mood={mood} size={size} />;
}
