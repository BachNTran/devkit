declare module 'virtual:facet-model' {
  import type { Model } from './types';
  const model: Model | null;
  export default model;
  export const modelSource: string;
}
interface Window {
  claude?: {
    hot?: {
      data?: unknown;
      ready?: (start: (data: unknown) => void) => void;
      snapshot?: (fn: () => unknown) => void;
    };
  };
}
