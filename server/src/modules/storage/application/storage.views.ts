export interface AppFileView {
  id: string;
  appSlug: string;
  ownerUserId: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  sha256: string;
  downloadUrl: string;
  createdAt: string;
}
