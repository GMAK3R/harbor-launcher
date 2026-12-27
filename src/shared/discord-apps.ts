/**
 * Discord applications Harbor can present itself as.
 *
 * The application the IPC socket handshakes with is what Discord files the
 * activity under — its name, its store entry and its icon (the one beside your
 * name in a voice channel) all come from that id. Harbor connects as its own
 * application by default, so the call icon is the Harbor logo; switching to
 * Minecraft files the activity as Minecraft instead.
 */

/** Discord's Minecraft application, offered as the alternative connection. */
export const MINECRAFT_APP_ID = '1402418491272986635'

/** Harbor's own application — the default, because its icon is the one shown in calls. */
export const HARBOR_APP_ID = '1584003882063896679'

/**
 * The application the presence connects as when settings.json has no id. Harbor's
 * own, because that is the application whose icon Discord draws beside your name
 * in a call. Switch it to MINECRAFT_APP_ID (Settings → Presence app) to have the
 * activity filed as Minecraft instead.
 */
export const DEFAULT_DISCORD_APP_ID = HARBOR_APP_ID
