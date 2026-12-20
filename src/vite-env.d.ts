/// <reference types="vite/client" />

declare const __IS_OFFLINE_STANDALONE__: boolean;

interface Window {
  __PLANDRAFT_ENV__?: {
    GITHUB_OWNER?: string;
    GITHUB_REPO?: string;
    GITHUB_BRANCH?: string;
    GITHUB_FOLDER?: string;
    GITHUB_TOKEN?: string;
    GITHUB_AUTOSAVE?: boolean;
    GITHUB_AUTOSAVE_INTERVAL?: number;
  };
}
