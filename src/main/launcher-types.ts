export interface LauncherGame {
  launcherId: string
  storeLabel: string
  storeId: string
  name: string
  installPath: string
  exePath?: string
  launchArgs?: string[]
  iconPath?: string
  /** Local artwork (an instance/pack icon) used to build the card cover. */
  coverPath?: string
  launchUri?: string
  coverUrl?: string
  description?: string
}

export interface LauncherDetection {
  id: string
  label: string
  path: string | null
  /** Harbor can import installed games from this launcher. */
  supported: boolean
  games: number
}

export interface LauncherScanResult {
  games: LauncherGame[]
  launchers: LauncherDetection[]
  errors: string[]
}

export interface LauncherProviderResult {
  detection: LauncherDetection
  games: LauncherGame[]
}
