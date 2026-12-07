interface ImportMetaEnv {
  readonly DEV: boolean;
  readonly PROD: boolean;
  readonly MODE: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
  readonly glob: <T = unknown>(
    pattern: string,
  ) => Record<string, () => Promise<T>>;
}

declare var __dirname: string;

declare module 'node:path' {
  const pathApi: {
    resolve: (...paths: string[]) => string;
  };
  export default pathApi;
}

declare module 'highlight.js/lib/languages/*' {
  import type { LanguageFn } from 'highlight.js';

  const lang: LanguageFn;
  export default lang;
}
