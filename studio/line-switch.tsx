// The line under the message box, on a phone and outside Coding, on or off, among what a person has set in Pi for all chats alike.
import { ErrorLine, SwitchRow, useAction } from "@earendil-works/pi-roam/v1/web";
import { type PreferenceControlProps, usePreference } from "@earendil-works/pi-roam/v1/web/preferences";
import { LineShown } from "./line-shown.ts";

export function LineSwitch({ label, description }: PreferenceControlProps) {
	const [shown, set] = usePreference(LineShown);
	const action = useAction();
	return (
		<>
			<SwitchRow
				checked={shown}
				data={{ "data-studio-line-shown": "" }}
				disabled={action.pending}
				description={description}
				label={label}
				onChange={(on) => void action.run((context) => set(on, context))}
			/>
			<ErrorLine text={action.error} />
		</>
	);
}
