interface ImportMetaEnv {
  readonly VITE_SUPABASE_URL?: string
  readonly VITE_SUPABASE_ANON_KEY?: string
  readonly BASE_URL: string
  readonly VITE_LOGIN_DEV?: string
}
interface ImportMeta {
  readonly env: ImportMetaEnv
}
