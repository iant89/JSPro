export { GitHubClient, type GitHubClientOptions } from "./GitHubClient";
export { GitHubError, type GitHubErrorKind } from "./errors";
export { parseRepoInput, refCandidates, type ParsedRepoInput, type RefCandidate } from "./parseRepoInput";
export { planImport, listFolders, cleanSubdir, MAX_FILES, MAX_FILE_BYTES, MAX_TOTAL_BYTES } from "./planImport";
export { downloadPlan, type DownloadOptions, type DownloadResult } from "./download";
export { importRepository, uniqueProjectName, ENTRY_CANDIDATES, type ImportRepositoryRequest, type ImportRepositoryResult } from "./importRepository";
export { resolveTarget, type ResolvedTarget } from "./resolveTarget";
export { loadRepository, type LoadedRepository } from "./loadRepository";
export type * from "./types";
