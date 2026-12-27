export interface UploadedAvatarMediaView {
  blobId: string;
  url: string;
  thumbnailUrl: string;
  displayUrl: string;
  dominantColor: string | null;
  width: number | null;
  height: number | null;
  mimeType: string;
  sizeBytes: number;
}
