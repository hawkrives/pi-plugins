// The person at a phone's head, on every page: their mark, and under it what is seldom needed.
import { IconButton } from "@earendil-works/elanor-react";
import { CheckIcon, Menu, navigate, PersonIcon, useMe, useMessages, usePopup } from "@earendil-works/pi-roam/v1/web";
import { MeModalRoute, PersonInitial } from "@earendil-works/pi-roam/v1/web/chrome";
import { useModalRouteHref } from "@earendil-works/pi-roam/v1/web/kit";
import styles from "./bar.module.css";
import { useGlobals } from "./globals.ts";
import { messages } from "./messages.ts";

export function PersonMenu() {
	const { t } = useMessages(messages);
	const popup = usePopup();
	const me = useMe();
	const profile = useModalRouteHref();
	const settings = useGlobals().find((each) => each.id === "settings");
	if (me?.kind !== "person") return null;
	return (
		<Menu.Root popup={popup}>
			<Menu.Trigger
				render={
					<IconButton
						aria-label={t("you", me.name)}
						className={styles.person}
						data-studio-person=""
						hierarchy="tertiary"
					/>
				}
			>
				<PersonInitial name={me.name} size="small" />
			</Menu.Trigger>
			<Menu.Portal>
				<Menu.Positioner align="end" sideOffset={6}>
					<Menu.Popup>
						<Menu.Item
							closeOnClick
							data-studio-account=""
							icon={<PersonIcon />}
							onClick={() => navigate(profile(MeModalRoute))}
						>
							{t("profile")}
						</Menu.Item>
						{settings === undefined ? null : (
							<Menu.Item
								aria-current={settings.now ? "page" : undefined}
								closeOnClick
								data-studio-global="settings"
								endAdornment={settings.now ? <CheckIcon /> : undefined}
								icon={<settings.Icon />}
								onClick={() => {
									if (!settings.now) navigate(settings.path);
								}}
							>
								{settings.title}
							</Menu.Item>
						)}
					</Menu.Popup>
				</Menu.Positioner>
			</Menu.Portal>
		</Menu.Root>
	);
}
