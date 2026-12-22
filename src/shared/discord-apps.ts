/**
 * Discord applications Harbor can present itself as. Discord takes the card's
 * title and icon from the application the IPC socket handshakes with, so the
 * choice is only a matter of which id is sent.
 */

/** Harbor's own application: the card reads Harbor with its logo. */
export const HARBOR_APP_ID = '1584003882063896679'

/** Discord's Minecraft application: the card reads Minecraft. */
export const MINECRAFT_APP_ID = '1402418491272986635'

/** Used when settings.json carries no explicit id. */
export const DEFAULT_DISCORD_APP_ID = MINECRAFT_APP_ID
