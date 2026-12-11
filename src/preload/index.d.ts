import type { HarborApi } from '../shared/types'

declare global {
  interface Window {
    api: HarborApi
  }
}

export {}
