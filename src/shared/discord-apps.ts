/**
 * Discord applications Harbor can present itself as.
 *
 * Two different things are at play: the application the IPC socket handshakes
 * with decides the icon (the app icon in voice chats and on the activity card),
 * while the activity's own `name` decides the text shown as the game. Harbor
 * connects as its own application so the icon and the clickable links are its
 * own, and spoofs the displayed game through `name`.
 */

/** Harbor's own application — the icon shown in voice chats. */
export const HARBOR_APP_ID = '1584003882063896679'

/** Discord's Minecraft application, available as an explicit override. */
export const MINECRAFT_APP_ID = '1402418491272986635'

/** The application the presence connects as when settings.json has no id. */
export const DEFAULT_DISCORD_APP_ID = HARBOR_APP_ID
