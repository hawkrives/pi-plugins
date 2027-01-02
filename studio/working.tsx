// The sign of a working agent, wherever Pi or a plugin shows it: three by three of Pi's pixels, lit in turn.
import type { WorkingMarkProps } from "@earendil-works/pi-roam/v1/web/transcript";
import styles from "./working.module.css";

const CELLS = [0, 1, 2, 3, 4, 5, 6, 7, 8] as const;

export function StudioWorking({ working, className }: WorkingMarkProps) {
	return (
		<span
			aria-hidden="true"
			className={className === undefined ? styles.mark : `${styles.mark} ${className}`}
			data-working={working ? "" : undefined}
		>
			{CELLS.map((cell) => (
				<i key={cell} />
			))}
		</span>
	);
}
