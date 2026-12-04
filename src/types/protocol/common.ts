import type { RequestId } from "../ids";

/** Every message across a worker/iframe boundary carries a discriminant and request id. */
export interface ProtocolMessage<T extends string> {
  type: T;
  id: RequestId;
}

/** A project file as sent to a worker: virtual path + exact source. */
export interface VirtualFile {
  fileId: string;
  path: string;
  content: string;
}

export interface ProtocolError {
  message: string;
  detail?: string;
}
