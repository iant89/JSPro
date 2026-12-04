/** Branded string IDs so a FileId can't be passed where a ProjectId is expected. */
declare const brand: unique symbol;
export type Brand<T, B extends string> = T & { readonly [brand]: B };

export type ProjectId = Brand<string, "ProjectId">;
export type FileId = Brand<string, "FileId">;
export type RunId = Brand<string, "RunId">;
export type RequestId = Brand<string, "RequestId">;

export const asProjectId = (value: string): ProjectId => value as ProjectId;
export const asFileId = (value: string): FileId => value as FileId;
export const asRunId = (value: string): RunId => value as RunId;
export const asRequestId = (value: string): RequestId => value as RequestId;
