/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_BUNDLE_VERSION?: string;
  readonly VITE_BUNDLE_BUILT_AT?: string;
  readonly VITE_BUNDLE_COMMIT?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
