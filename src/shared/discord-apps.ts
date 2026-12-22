/**
 * Discord applications Harbor can present itself as. Discord takes the card's
 * icon and its place in the activity list from the application the IPC socket
 * handshakes with; the title line comes from the activity's own `name` field.
 */

/** Harbor's own application, kept for reference. */
export const HARBOR_APP_ID = '1584003882063896679'

/** Discord's Minecraft application. */
export const MINECRAFT_APP_ID = '1402418491272986635'

/** The application the presence connects as when settings.json has no id. */
export const DEFAULT_DISCORD_APP_ID = MINECRAFT_APP_ID
