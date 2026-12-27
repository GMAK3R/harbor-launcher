/**
 * Discord applications Harbor can present itself as.
 *
 * The application the IPC socket handshakes with is what Discord files the
 * activity under — its name, its store entry and its icon (including the small
 * one beside your name in a voice channel) all come from that id. Harbor
 * connects as Minecraft by default, so the activity is Minecraft everywhere
 * rather than pointing at Harbor's own application.
 */

/** Discord's Minecraft application — the default connection. */
export const MINECRAFT_APP_ID = '1402418491272986635'

/** Harbor's own application, for anyone who would rather show that instead. */
export const HARBOR_APP_ID = '1584003882063896679'

/** The application the presence connects as when settings.json has no id. */
export const DEFAULT_DISCORD_APP_ID = MINECRAFT_APP_ID
