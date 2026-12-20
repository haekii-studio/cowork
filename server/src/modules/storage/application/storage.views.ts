export interface AppFileView {
  id: string;
  appSlug: string;
  ownerUserId: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  sha256: string;
  width: number | null;
  height: number | null;
  dominantColor: string | null;
  downloadUrl: string;
  thumbnailUrl: string | null;
  createdAt: string;
}
